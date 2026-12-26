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

async function preparer(inscription: number, prix = 1) {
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
  regler.run('inscription', String(inscription));
  regler.run('prix', JSON.stringify({ texteduc: prix }));
  let appelsIA = 0;
  let envoye: { pages?: string } = {};
  const poster = async (chemin: string, corps: unknown, reponseIA: unknown, status = 200, pages = 0, analyse = '') => {
    vi.stubGlobal('fetch', async (_: string, o: { body: string }) => {
      appelsIA++;
      envoye = JSON.parse(o.body);
      return Response.json(reponseIA, { status });
    });
    const r = await appeler(chemin, { method: 'POST', body: JSON.stringify(corps), headers: { ...(pages && { 'X-TextEduc-Pages': String(pages) }), ...(analyse && { 'X-TextEduc-Analyse': analyse }) } });
    return { statut: r.status, corps: (await r.json()) as { text?: string; error?: string; id?: string } };
  };
  const lire = (pages = ['Le chat dort.'], status = 200, annoncees = pages.length) =>
    poster('/api/ocr', { dataUrl: 'data:application/pdf;base64,AAAA' }, { pages: pages.map((markdown) => ({ markdown })) }, status, annoncees);
  const creer = (mots: string[] = ['chat']) =>
    poster('/api/adapt', { kind: 'trous', text: 'Le chat dort sur le tapis du salon.' }, { choices: [{ message: { content: JSON.stringify({ mots_cles: mots }) } }], usage: {} });
  const importer = (pages = 0) => poster('/api/document', {}, {}, 200, pages);
  const ouvrir = async (pages = 1) => poster('/api/grammaire/ouvrir', {}, {}, 200, pages);
  const annuler = (id: string) => poster('/api/grammaire/annuler', {}, {}, 200, 0, id);
  const analyser = (id: string, mots = 40, status = 200) =>
    poster('/api/grammaire', { phrases: [Array.from({ length: mots }, (_, i) => ({ i, w: 'chat' }))] }, { choices: [{ message: { content: '{"m":[[0,"N","S",""]]}' } }], usage: {} }, status, 0, id);
  const pris = () => (BUDGET.sql.prepare('SELECT pris_mois AS n FROM credits_comptes').get() as { n: number } | undefined)?.n ?? 0;
  const documents = () => (BUDGET.sql.prepare('SELECT COALESCE(SUM(requetes), 0) AS n FROM conso').get() as { n: number }).n;
  const prixAffiche = async () => (await appeler('/api/prix')).json();
  return { sql: BUDGET.sql, lire, creer, importer, ouvrir, annuler, analyser, pris, documents, prixAffiche, appelsIA: () => appelsIA, pagesLues: () => envoye.pages };
}

describe('TextEduc : un crédit par document validé, première création comprise', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('prend 1 crédit par document de 5 pages au plus, et comprend la création', async () => {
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
    expect([t.pris(), await t.prixAffiche()]).toEqual([0, { prix: 1, nom: ['crédit', 'crédits'], comprise: false, reste: 30, grammaire: 1 }]);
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
    expect(await t.prixAffiche()).toEqual({ prix: 2, nom: ['crédit', 'crédits'], comprise: true, reste: 28, grammaire: 1 });
  });
  it('prend 1 crédit par tranche de 5 pages, et ne fait lire que les pages payées', async () => {
    for (const [pages, credits, lues] of [[1, 1, '0-4'], [5, 1, '0-4'], [6, 2, '0-9'], [10, 2, '0-9'], [100, 20, '0-99']] as const) {
      const t = await preparer(50);
      await t.lire(['page'], 200, pages);
      expect([pages, t.pris(), t.pagesLues()]).toEqual([pages, credits, lues]);
      await t.importer(pages);
      expect(t.pris()).toBe(2 * credits);
      await t.creer();
      expect(t.pris()).toBe(2 * credits);
    }
  });
  it('rend toutes les tranches d’un PDF illisible, et refuse avant de lire si le solde ne suffit pas', async () => {
    const t = await preparer(3);
    await t.lire(['x'], 500, 12);
    expect(t.pris()).toBe(0);
    const avant = t.appelsIA();
    const r = await t.lire(['x'], 200, 16);
    expect([r.statut, r.corps.error?.includes('ce document en demande 4 crédits'), t.appelsIA() - avant, t.pris()]).toEqual([429, true, 0, 0]);
  });
  it('refuse sans rien prendre un PDF dont le nombre de pages manque', async () => {
    const t = await preparer(30);
    expect([(await t.lire(['x'], 200, 0)).statut, t.appelsIA(), t.pris()]).toEqual([400, 0, 0]);
  });
});

describe('TextEduc : grammaire en option, un crédit par page de 500 mots', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('prend le prix une fois à l’ouverture, puis rien par lot, et n’est pas une génération', async () => {
    const t = await preparer(30);
    const { corps } = await t.ouvrir(3);
    expect(t.pris()).toBe(3);
    for (let i = 0; i < 3; i++) expect((await t.analyser(corps.id!)).statut).toBe(200);
    expect([t.pris(), t.documents()]).toEqual([3, 0]);
    // La création qui suit n'est pas « comprise » : ce n'est pas un document.
    await t.creer();
    expect(t.pris()).toBe(4);
  });
  it('refuse sans paiement, avant tout appel à l’IA', async () => {
    const t = await preparer(30);
    expect([(await t.analyser('')).statut, (await t.analyser('inconnu')).statut, t.appelsIA()]).toEqual([402, 402, 0]);
  });
  it('ne sert pas plus de mots que les pages payées ; un lot raté ne compte pas', async () => {
    const t = await preparer(30);
    const id = (await t.ouvrir(1)).corps.id!;
    expect((await t.analyser(id, 50, 500)).statut).not.toBe(200);
    for (let i = 0; i < 20; i++) expect((await t.analyser(id, 50)).statut).toBe(200);
    expect((await t.analyser(id, 50)).statut).toBe(402);
    expect(t.pris()).toBe(1);
  });
  it('rend les crédits si rien n’a été analysé, jamais après un résultat', async () => {
    const t = await preparer(30);
    const a = (await t.ouvrir(2)).corps.id!;
    await t.analyser(a, 40, 500);
    await t.annuler(a);
    expect([t.pris(), (await t.analyser(a)).statut]).toEqual([0, 402]);
    const b = (await t.ouvrir(2)).corps.id!;
    await t.analyser(b);
    await t.annuler(b);
    expect(t.pris()).toBe(2);
  });
  it('refuse d’ouvrir si le solde ne suffit pas ou si les pages manquent', async () => {
    const t = await preparer(2);
    const r = await t.ouvrir(3);
    expect([r.statut, r.corps.error?.includes('cette option en demande 3 crédits'), (await t.ouvrir(0)).statut, t.pris()]).toEqual([429, true, 400, 0]);
  });
});
