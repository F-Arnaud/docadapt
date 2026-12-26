/**
 * Worker Cloudflare de TextEduc : l'application (dist/) et son API, sans passer par Vercel.
 *   - texteduc.numeduc.fr      : version web (Worker « texteduc »)
 *   - app-texteduc.numeduc.fr  : version Play Store (Worker « texteduc-app », environnement « app » de wrangler.jsonc)
 *
 * L'API réutilise tels quels les fichiers de api/ (les mêmes que sur Vercel) : ce fichier ne fait que
 * l'adaptation entre une requête Cloudflare et le format « Vercel » attendu par ces fonctions.
 * La clé Mistral est un secret Cloudflare (MISTRAL_API_KEY), jamais dans le code.
 */
import adapt from '../api/adapt.js';
import grammaire from '../api/grammaire.js';
import ocr from '../api/ocr.js';
import type { ApiRequest, ApiResponse } from '../api/_lib/http.js';
// @ts-expect-error fichier JavaScript commun aux Workers des applis NumEduc (copie de numeduc/src/acces-testeurs.js)
import { verifierAcces } from './acces-testeurs.js';
import { ENTETE_ANALYSE } from '../shared/types.js';
import { ENTETE_PAGES, lirePages, MOTS_PAR_PAGE, tranches } from '../shared/pages.js';
import { handleRelais, PREFIXE_RELAIS, type DONamespace } from './relais';
import { brancherCompteur, compterDocument, generationEnCours } from '../api/_lib/compteur-budget.js';
// @ts-expect-error fichier JavaScript commun aux Workers des applis NumEduc (copie de numeduc/src/credits.js)
import { optionPayee, ouvrirGeneration, prixAppli } from './credits.js';

// Durable Object du relais photo ordinateur ↔ téléphone.
export { RelaisPhoto } from './relais';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Espace KV « numeduc-testeurs » (interrupteur tous / inscrits / testeurs) ; absent = accès ouvert. */
  TESTEURS?: unknown;
  MISTRAL_API_KEY?: string;
  MISTRAL_MODEL?: string;
  MISTRAL_QCM_MODEL?: string;
  MISTRAL_GRAMMAR_MODEL?: string;
  /** Base D1 « numeduc-budget » : compteur Mistral du tableau de bord Budget de numeduc.fr. */
  BUDGET?: unknown;
  COMPTEUR_CLE?: string;
  /** Version fermée : adresse de la version web vers laquelle renvoyer. Absente = version ouverte. */
  FERMEE_VERS?: string;
  /** Relais de la photo prise au téléphone vers l'ordinateur (cloudflare/relais.ts). */
  RELAIS_PHOTO?: DONamespace;
}

type Handler = (req: ApiRequest, res: ApiResponse) => Promise<void>;
const API: Record<string, Handler> = { adapt, grammaire, ocr };

// En-têtes de sécurité : l'appli ne peut être intégrée (iframe) que sur numeduc.fr.
const EN_TETES: Record<string, string> = {
  'Content-Security-Policy': "frame-ancestors 'self' https://numeduc.fr https://www.numeduc.fr",
  'X-Content-Type-Options': 'nosniff',
};

const CHEMIN_RELAIS = new RegExp(`^${PREFIXE_RELAIS}/[A-Za-z0-9_-]{22}$`);

/**
 * Le téléphone qui a scanné le QR code n'est pas forcément connecté au compte ouvert sur l'ordinateur : il peut
 * charger la page du relais et y déposer sa photo. Ouvrir un relais (POST) et les API de l'IA demandent le compte.
 */
export function ouvertAuTelephone(request: Request, url: URL): boolean {
  if (CHEMIN_RELAIS.test(url.pathname)) return request.method === 'PUT';
  if (request.method !== 'GET' || url.pathname.startsWith('/api/')) return false;
  if (url.pathname === '/') return /^[A-Za-z0-9_-]{22}$/.test(url.searchParams.get('relais') ?? '');
  return /\.(js|css|woff2?|svg|png|ico|webmanifest)$/.test(url.pathname);
}

const VARIABLES = ['MISTRAL_API_KEY', 'MISTRAL_MODEL', 'MISTRAL_QCM_MODEL', 'MISTRAL_GRAMMAR_MODEL'] as const;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function appelerApi(handler: Handler, request: Request, env: Env): Promise<Response> {
  brancherCompteur(env, request.headers.get('X-NumEduc-Compteur'));
  // Les fonctions de api/ lisent leurs réglages dans process.env (comme sur Vercel).
  const pe = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
  if (pe) for (const k of VARIABLES) if (env[k]) pe[k] = env[k];

  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  headers['host'] = new URL(request.url).host;
  let body: unknown = undefined;
  if (request.method === 'POST') {
    const brut = await request.text();
    try {
      body = brut ? JSON.parse(brut) : {};
    } catch {
      body = brut; // le handler renverra 400
    }
  }

  let status = 200;
  let reponse: Response | null = null;
  const enTetes = new Headers({ 'Cache-Control': 'no-store' });
  const res: ApiResponse = {
    status(code) {
      status = code;
      return res;
    },
    json(payload) {
      enTetes.set('Content-Type', 'application/json; charset=utf-8');
      reponse = new Response(JSON.stringify(payload), { status, headers: enTetes });
    },
    setHeader(name, value) {
      enTetes.set(name, value);
    },
  };
  await handler({ method: request.method, headers, body }, res);
  return reponse ?? json(500, { error: 'Erreur inconnue.' });
}

/** L'IA peut répondre sans rien proposer : un document compte seulement s'il contient des mots ou des questions. */
export function contientDocument(r: unknown): boolean {
  return Object.values((r ?? {}) as Record<string, unknown>).some((v) => Array.isArray(v) && v.length > 0);
}

/** Version fermée (FERMEE_VERS dans wrangler.jsonc) : les pages renvoient vers la version web, l'API ne répond plus. */
export function versionFermee(url: URL, env: { FERMEE_VERS?: string }): Response | null {
  if (!env.FERMEE_VERS) return null;
  if (url.pathname.startsWith('/api/')) {
    return json(403, { error: `Cette version de TextEduc est fermée pour le moment. Utilisez la version web : ${env.FERMEE_VERS}` });
  }
  return new Response(null, { status: 302, headers: { Location: env.FERMEE_VERS, 'Cache-Control': 'no-store' } });
}

/** Nombre de mots d'un lot de grammaire. Une demande mal formée est refusée ensuite par api/grammaire.ts. */
async function motsEnvoyes(request: Request): Promise<number> {
  const corps = (await request.clone().json().catch(() => null)) as { phrases?: unknown } | null;
  return Array.isArray(corps?.phrases) ? corps.phrases.flat().length : 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const fermee = versionFermee(url, env);
    if (fermee) return fermee;
    // Interrupteur de numeduc.fr/admin : « tous », « inscrits » (compte NumEduc obligatoire) ou « testeurs ».
    if (!ouvertAuTelephone(request, url)) {
      const refus: Response | null = await verifierAcces(request, env);
      if (refus) return refus;
    }

    if (url.pathname === PREFIXE_RELAIS || url.pathname.startsWith(PREFIXE_RELAIS + '/')) {
      return handleRelais(request, env.RELAIS_PHOTO, url);
    }
    if (url.pathname === '/api/prix' && request.method === 'GET') return json(200, await prixAppli(request, env, 'texteduc'));
    // Document validé dont le texte est lu par le navigateur (Word, PDF avec du texte) : même prix qu'un document lu par l'IA.
    // Ses pages sont comptées par le navigateur, sans contrôle : cette lecture ne coûte rien.
    if (url.pathname === '/api/document' && request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) return json(403, { error: 'Requête refusée.' });
      const credits = await ouvrirGeneration(request, env, 'texteduc', { document: true, quantite: tranches(lirePages(request.headers.get(ENTETE_PAGES))) });
      if (credits.refus) return json(429, { error: credits.refus });
      await credits.fin(true);
      return json(200, {});
    }
    // Grammaire : prix pris une fois pour tout le texte, selon ses pages, quand la personne la demande ; rendu si rien n'a pu être analysé.
    if (/^\/api\/grammaire\/(ouvrir|annuler)$/.test(url.pathname) && request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) return json(403, { error: 'Requête refusée.' });
      if (url.pathname.endsWith('annuler')) {
        await (await optionPayee(request, env, request.headers.get(ENTETE_ANALYSE))).annuler();
        return json(200, {});
      }
      const pages = lirePages(request.headers.get(ENTETE_PAGES));
      if (!pages) return json(400, { error: 'Rechargez la page pour analyser ce texte.' });
      // Le double des mots payés : les élisions (l', d'…) et les mots oubliés, renvoyés une fois, ne se paient pas.
      const analyse = await ouvrirGeneration(request, env, 'texteduc', { option: 'grammaire', quantite: pages, contenance: pages * MOTS_PAR_PAGE * 2 });
      return analyse.refus ? json(429, { error: analyse.refus }) : json(200, { id: analyse.id ?? '' });
    }
    if (url.pathname.startsWith('/api/')) {
      const handler = API[url.pathname.slice(5).replace(/\/$/, '')];
      if (!handler) return json(404, { error: 'Adresse inconnue.' });
      if (request.method !== 'POST') return appelerApi(handler, request, env);
      // Crédits du compte : une adaptation (texte à trous, questions) = une génération, rendue si elle échoue.
      // Un document lu par l'IA prend aussi ce prix, par tranche de 5 pages ; api/ocr.ts ne fait lire que les pages payées. La première création est alors comprise.
      // La grammaire est payée à son ouverture (ci-dessus) ; ses appels ne prennent rien de plus, leur coût est suivi.
      const analyse = handler === grammaire ? await optionPayee(request, env, request.headers.get(ENTETE_ANALYSE), await motsEnvoyes(request)) : null;
      if (analyse?.refus) return json(402, { error: analyse.refus });
      const credits = await ouvrirGeneration(request, env, 'texteduc', { aide: handler === grammaire, aidesMax: 0, document: handler === ocr, quantite: handler === ocr ? tranches(lirePages(request.headers.get(ENTETE_PAGES))) : 1, avecDocuments: handler === adapt });
      if (credits.refus) return json(429, { error: credits.refus });
      const reponse = await generationEnCours.run(credits, () => appelerApi(handler, request, env));
      const recu = reponse.ok && handler !== grammaire ? await reponse.clone().json() : null;
      const cree = reponse.ok && (handler === adapt ? contientDocument(recu) : handler !== ocr || !!(recu as { text: string }).text.trim());
      if (cree && handler === adapt) await compterDocument(env, request.headers.get('X-NumEduc-Compteur'));
      if (analyse) {
        const etiquettes = reponse.ok ? ((await reponse.clone().json()) as { mots: object }).mots : {};
        await (Object.keys(etiquettes).length ? analyse.servie() : analyse.echec());
      }
      await credits.fin(cree);
      return reponse;
    }

    const brut = await env.ASSETS.fetch(request);
    const res = new Response(brut.body, brut);
    for (const [k, v] of Object.entries(EN_TETES)) res.headers.set(k, v);
    return res;
  },
};
