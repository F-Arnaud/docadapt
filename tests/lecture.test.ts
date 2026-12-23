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
  const poster = async (chemin: string, corps: unknown, reponseIA: unknown, status = 200) => {
    vi.stubGlobal('fetch', async () => {
      appelsIA++;
      return Response.json(reponseIA, { status });
    });
    const r = await appeler(chemin, { method: 'POST', body: JSON.stringify(corps) });
    return { statut: r.status, corps: (await r.json()) as { text?: string; error?: string } };
  };
  const lire = (pages = ['Le chat dort.'], status = 200) =>
    poster('/api/ocr', { dataUrl: 'data:application/pdf;base64,AAAA' }, { pages: pages.map((markdown) => ({ markdown })) }, status);
  const creer = (mots: string[] = ['chat']) =>
    poster('/api/adapt', { kind: 'trous', text: 'Le chat dort sur le tapis du salon.' }, { choices: [{ message: { content: JSON.stringify({ mots_cles: mots }) } }], usage: {} });
  const importer = () => poster('/api/document', {}, {});
  const pris = () => (BUDGET.sql.prepare('SELECT pris_mois AS n FROM credits_comptes').get() as { n: number } | undefined)?.n ?? 0;
  const documents = () => (BUDGET.sql.prepare('SELECT COALESCE(SUM(requetes), 0) AS n FROM conso').get() as { n: number }).n;
  const prixAffiche = async () => (await appeler('/api/prix')).json();
  return { sql: BUDGET.sql, lire, creer, importer, pris, documents, prixAffiche, appelsIA: () => appelsIA };
}

describe('TextEduc : un crédit par document validé, première création comprise', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('prend 1 crédit par document, quel que soit le nombre de pages, et comprend la création', async () => {
    const t = await preparer(30);
    await t.lire(['page 1', 'page 2', 'page 3']);
    await t.importer();
    expect([t.pris(), t.documents()]).toEqual([2, 0]);
    await t.creer();
    expect([t.pris(), t.documents()]).toEqual([2, 1]);
  });
  it('prend 1 crédit pour un texte tapé et pour une deuxième création', async () => {
    const t = await preparer(30);
    await t.creer();
    expect(t.pris()).toBe(1);
    await t.lire();
    await t.creer();
    await t.creer();
    expect(t.pris()).toBe(3);
  });
  it('ne comprend qu’une création sur deux simultanées', async () => {
    const t = await preparer(30);
    await t.lire();
    await t.lire();
    await Promise.all([t.creer(), t.creer()]);
    expect(t.pris()).toBe(3);
  });
  it('garde la création comprise après un échec', async () => {
    const t = await preparer(30);
    await t.lire();
    await t.creer([]);
    await t.creer();
    expect([t.pris(), t.documents()]).toEqual([1, 1]);
  });
  it('rend le crédit d’un document illisible ou sans texte', async () => {
    const t = await preparer(30);
    expect((await t.lire(['x'], 500)).statut).toBe(502);
    await t.lire([' ']);
    expect([t.pris(), await t.prixAffiche()]).toEqual([0, { prix: 1, nom: ['crédit', 'crédits'], comprise: false, reste: 30 }]);
  });
  it('refuse un document sans crédit avant d’appeler l’IA, mais laisse faire la création comprise', async () => {
    const t = await preparer(1);
    await t.lire();
    const avant = t.appelsIA();
    const r = await t.lire();
    expect([r.statut, r.corps.error?.includes('ce document en demande 1 crédit'), t.appelsIA() - avant]).toEqual([429, true, 0]);
    expect((await t.importer()).statut).toBe(429);
    expect([(await t.creer()).statut, (await t.creer()).statut, t.pris()]).toEqual([200, 429, 1]);
  });
  it('ne comprend plus la création après 7 jours', async () => {
    const t = await preparer(30);
    await t.lire();
    t.sql.prepare('UPDATE credits_mouvements SET ts = ?').run(new Date(Date.now() - 8 * 86400000).toISOString());
    await t.creer();
    expect(t.pris()).toBe(2);
  });
  it('annonce le prix réglé dans l’admin, le solde et la création comprise', async () => {
    const t = await preparer(30, 2);
    await t.lire();
    expect(await t.prixAffiche()).toEqual({ prix: 2, nom: ['crédit', 'crédits'], comprise: true, reste: 28 });
  });
});
