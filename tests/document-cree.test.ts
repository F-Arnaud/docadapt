import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../cloudflare/worker';

type Ligne = unknown[];
/** Base D1 simulée : garde les valeurs ajoutées à la table « conso ». */
function base() {
  const lignes: Ligne[] = [];
  const prepare = (sql: string) => ({
    bind: (...v: Ligne) => ({ run: async () => void (sql.includes('INSERT INTO conso') && lignes.push(v)) }),
    run: async () => undefined,
  });
  return { lignes, prepare };
}
async function adapter(kind: string, reponseIA: unknown, entetes: Record<string, string> = {}) {
  vi.stubGlobal('fetch', async () => Response.json({ choices: [{ message: { content: JSON.stringify(reponseIA) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  const BUDGET = base();
  const env = { ASSETS: { fetch }, BUDGET, COMPTEUR_CLE: 'numadapt-web', MISTRAL_API_KEY: 'x' };
  const r = await worker.fetch(
    new Request('https://texteduc.numeduc.fr/api/adapt', {
      method: 'POST',
      headers: { Origin: 'https://texteduc.numeduc.fr', ...entetes },
      body: JSON.stringify({ kind, text: 'Le chat dort sur le tapis du salon.' }),
    }),
    env,
  );
  // Colonnes : jour, source, projet, modèle, requêtes, …
  const documents = BUDGET.lignes.filter((l) => Number(l[4]) > 0).map((l) => [l[2], l[3], l[4]]);
  return { statut: r.status, appels: BUDGET.lignes.length - documents.length, documents };
}
const QCM = { qcm: [{ question: 'Où dort le chat ?', choix: ['tapis', 'lit'], bonne_reponse: 0 }], questions: ['Qui dort ?'] };

describe('compteur des documents créés', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('compte un seul document pour un QCM fait en deux appels, sans compte NumEduc', async () => {
    expect(await adapter('qcm', QCM)).toEqual({ statut: 200, appels: 2, documents: [['numadapt-web', 'texteduc-generation', 1]] });
  });
  it('ne compte rien si l’IA ne propose rien', async () => {
    expect((await adapter('trous', { mots_cles: [] })).documents).toEqual([]);
  });
  it('ne compte rien pour FluxEduc, dont la fiche est déjà comptée', async () => {
    expect((await adapter('trous', { mots_cles: ['chat'] }, { 'X-NumEduc-Compteur': 'fluxeduc-via-texteduc' })).documents).toEqual([]);
  });
});
