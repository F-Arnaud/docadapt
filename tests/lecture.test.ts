import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../cloudflare/worker';
// @ts-expect-error fichier JavaScript commun aux Workers
import { fabriquerCookie } from '../cloudflare/acces-testeurs.js';

const COMPTE = 'prof@exemple.fr';

/** Vraie base SQLite en mémoire, avec l'interface de D1. */
function base() {
  const sql = new DatabaseSync(':memory:');
  // Le Worker ne crée cette table qu'une fois par démarrage, alors que chaque essai a sa base.
  sql.exec(`CREATE TABLE conso (jour TEXT, source TEXT, projet TEXT, modele TEXT, requetes INTEGER, tokens_entree INTEGER,
    tokens_sortie INTEGER, unites INTEGER, maj TEXT, PRIMARY KEY (jour, source, projet, modele))`);
  const run = (s: string, v: never[]) => {
    const st = sql.prepare(s);
    return st.columns().length ? { results: st.all(...v), meta: { changes: 0 } } : { results: [], meta: { changes: Number(st.run(...v).changes) } };
  };
  const prepare = (s: string, v: never[] = []): Record<string, unknown> => ({
    bind: (...x: never[]) => prepare(s, x), exec: () => run(s, v),
    run: async () => run(s, v), all: async () => run(s, v), first: async () => run(s, v).results[0] ?? null,
  });
  const batch = async (l: { exec(): unknown }[]) => l.map((p) => p.exec());
  return { sql, prepare, batch };
}

async function preparer(parMois: number, prix = 1) {
  const valeurs = new Map([['reglage:secret', 's'], ['reglage:acces', 'inscrits'], [`utilisateur:${COMPTE}`, '{}']]);
  const TESTEURS = {
    get: async (c: string, o?: { type?: string }) => (o?.type === 'json' ? JSON.parse(valeurs.get(c) ?? 'null') : valeurs.get(c) ?? null),
    put: async (c: string, v: string) => void valeurs.set(c, v),
  };
  const BUDGET = base();
  const env = { ASSETS: { fetch }, BUDGET, TESTEURS, COMPTEUR_CLE: 'numadapt-web', MISTRAL_API_KEY: 'x' };
  const Cookie = (await fabriquerCookie(TESTEURS, COMPTE)).split(';')[0];
  const appeler = (chemin: string, init: RequestInit = {}) =>
    worker.fetch(new Request('https://texteduc.numeduc.fr' + chemin, { ...init, headers: { Cookie, Origin: 'https://texteduc.numeduc.fr', ...init.headers } }), env);
  await appeler('/api/prix');
  const regler = BUDGET.sql.prepare('INSERT INTO credits_reglages VALUES (?, ?)');
  regler.run('mode', '"bloquer"');
  regler.run('par_mois', String(parMois));
  regler.run('prix', JSON.stringify({ texteduc: prix }));
  let appelsIA = 0;
  const poster = async (chemin: string, corps: unknown, reponseIA: unknown, status = 200, etat = 'suite') => {
    vi.stubGlobal('fetch', async () => {
      appelsIA++;
      return Response.json(reponseIA, { status });
    });
    const r = await appeler(chemin, { method: 'POST', headers: { 'X-TextEduc-Import': etat }, body: JSON.stringify(corps) });
    return { statut: r.status, corps: (await r.json()) as { text?: string; error?: string } };
  };
  const lire = (pages = ['Le chat dort.'], status = 200, etat = 'suite') =>
    poster('/api/ocr', { dataUrl: 'data:application/pdf;base64,AAAA' }, { pages: pages.map((markdown) => ({ markdown })) }, status, etat);
  const creer = (mots: string[] = ['chat']) =>
    poster('/api/adapt', { kind: 'trous', text: 'Le chat dort sur le tapis du salon.' }, { choices: [{ message: { content: JSON.stringify({ mots_cles: mots }) } }], usage: {} });
  const importer = (etat: string) => poster('/api/import', {}, {}, 200, etat);
  const pris = () => (BUDGET.sql.prepare('SELECT pris_mois AS n FROM credits_comptes').get() as { n: number } | undefined)?.n ?? 0;
  const documents = () => (BUDGET.sql.prepare('SELECT COALESCE(SUM(requetes), 0) AS n FROM conso').get() as { n: number }).n;
  const prixAffiche = async () => (await appeler('/api/prix')).json();
  return { sql: BUDGET.sql, lire, creer, importer, pris, documents, prixAffiche, appelsIA: () => appelsIA };
}

describe('TextEduc : crédits pris à la création, un par document importé', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ne prend rien à la lecture, puis 1 crédit par document lu, et compte 1 document', async () => {
    const t = await preparer(30);
    await t.lire(['page 1', 'page 2', 'page 3']);
    await t.lire();
    expect([t.pris(), t.documents()]).toEqual([0, 0]);
    await t.creer();
    expect([t.pris(), t.documents()]).toEqual([2, 1]);
  });
  it('prend 1 crédit pour un texte tapé, pour une photo, et pour une deuxième création', async () => {
    const t = await preparer(30);
    await t.creer();
    expect(t.pris()).toBe(1);
    await t.lire();
    await t.creer();
    expect(t.pris()).toBe(2);
    await t.creer();
    expect(t.pris()).toBe(3);
  });
  it('ne fait pas payer deux fois les lectures à deux créations simultanées', async () => {
    const t = await preparer(30);
    for (let i = 0; i < 3; i++) await t.lire();
    await Promise.all([t.creer(), t.creer()]);
    expect(t.pris()).toBe(4);
  });
  it('rend tout après une création ratée ; les lectures restent dues à la suivante', async () => {
    const t = await preparer(30);
    await t.lire();
    await t.lire();
    await t.creer([]);
    expect(t.pris()).toBe(0);
    await t.creer();
    expect(t.pris()).toBe(2);
  });
  it('refuse une lecture de trop avant d’appeler l’IA, puis laisse créer', async () => {
    const t = await preparer(2);
    await t.lire();
    await t.lire();
    const avant = t.appelsIA();
    const r = await t.lire();
    expect([r.statut, r.corps.error?.includes('la création en demanderait 3 crédits'), t.appelsIA() - avant]).toEqual([429, true, 0]);
    expect([(await t.creer()).statut, t.pris()]).toEqual([200, 2]);
    expect([(await t.creer()).statut, (await t.lire()).statut, t.pris()]).toEqual([429, 429, 2]);
  });
  it('garde les lectures en attente quand la création est refusée', async () => {
    const t = await preparer(2);
    await t.lire();
    await t.lire();
    t.sql.prepare("UPDATE credits_reglages SET valeur = '1' WHERE cle = 'par_mois'").run();
    expect((await t.creer()).statut).toBe(429);
    expect(await t.prixAffiche()).toMatchObject({ prix: 2, lectures: 2 });
  });
  it('ne compte pas une lecture ratée, vide ou vieille de plus de 24 heures', async () => {
    const t = await preparer(30);
    await t.lire(['x'], 500);
    await t.lire([' ']);
    expect(await t.prixAffiche()).toMatchObject({ prix: 1, lectures: 0 });
    await t.lire();
    await t.lire();
    t.sql.prepare('UPDATE credits_mouvements SET ts = ?').run(new Date(Date.now() - 25 * 3600000).toISOString());
    await t.creer();
    expect(t.pris()).toBe(1);
  });
  it('compte aussi les fichiers lus par le navigateur, sans jamais les refuser', async () => {
    const t = await preparer(2);
    await t.importer('nouveau');
    await t.lire();
    await t.creer();
    expect(t.pris()).toBe(2);
    expect((await t.importer('suite')).statut).toBe(200);
  });
  it('ne fait pas payer un document remplacé ou effacé', async () => {
    const t = await preparer(30);
    await t.importer('nouveau');
    await t.lire(['a'], 200, 'nouveau');
    expect(await t.prixAffiche()).toMatchObject({ prix: 1, lectures: 1 });
    await t.lire();
    await t.importer('efface');
    expect(await t.prixAffiche()).toMatchObject({ prix: 1, lectures: 0 });
  });
  it('annonce le prix avant la création, selon le réglage de l’admin', async () => {
    const t = await preparer(30, 2);
    expect(await t.prixAffiche()).toEqual({ prix: 2, lectures: 0, nom: ['crédit', 'crédits'] });
    await t.lire();
    await t.lire();
    expect(await t.prixAffiche()).toEqual({ prix: 4, lectures: 2, nom: ['crédit', 'crédits'] });
  });
});
