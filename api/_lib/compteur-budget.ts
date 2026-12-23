/**
 * Compteur de consommation des API d'IA pour le tableau de bord Budget de numeduc.fr (/admin/budget).
 *
 * Après chaque réponse réussie de Mistral, ajoute ses jetons (ou ses pages d'OCR) à la ligne du jour
 * dans la base D1 « numeduc-budget » (binding BUDGET), sous la clé COMPTEUR_CLE (ex. « exoeduc-web »).
 * Le coût en euros est calculé à l'affichage, avec les prix des réglages du tableau de bord.
 * Sans binding BUDGET (tests, développement), ne fait rien. Une erreur d'écriture ne bloque jamais l'appli.
 * Même fichier dans ExoEduc et docadapt (TextEduc), version JS dans numeduc-pictos ; table décrite
 * dans numeduc/src/budget.js.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** Génération en cours d'un compte (cloudflare/credits.js) : reçoit la consommation de ses propres appels, même si plusieurs demandes se croisent. */
export const generationEnCours = new AsyncLocalStorage<{ noter(source: string, modele: string, entree?: number, sortie?: number, unites?: number): void }>();

interface D1Like {
  prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown> }; run(): Promise<unknown> };
}

let base: D1Like | null = null;
let cle = "";
let tablePrete = false;

/**
 * Appels faits pour le compte d'une autre appli NumEduc (en-tête X-NumEduc-Compteur) : les jetons vont
 * à sa clé et aucune génération TextEduc n'est comptée, pour ne pas compter deux fois (demande d'Arnaud,
 * 22/12/2026). Seules les clés de cette liste sont acceptées.
 */
const CLES_APPELANTES = ["fluxeduc-via-texteduc"];

/** À appeler au début de chaque requête du Worker. */
export function brancherCompteur(env: { BUDGET?: unknown; COMPTEUR_CLE?: string }, appelant?: string | null): void {
  base = (env.BUDGET as D1Like) || null;
  const pourAutre = !!appelant && CLES_APPELANTES.includes(appelant);
  cle = (pourAutre ? (appelant as string) : env.COMPTEUR_CLE || "").slice(0, 80);
}

function jourParis(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/**
 * Ajoute à la ligne du jour (source, clé, modèle). Un document demande un ou plusieurs appels à Mistral (deux pour
 * un QCM, un second essai…) : les appels n'ajoutent que leurs jetons (requetes = 0) et le document créé est compté
 * une seule fois par compterDocument, comme dans ExoEduc.
 */
export async function compterConso(source: string, modele: string, entree: number, sortie: number, unites: number, requetes = 0, projet = cle): Promise<void> {
  if (!base || !projet) return;
  try {
    if (!tablePrete) {
      await base.prepare(
        `CREATE TABLE IF NOT EXISTS conso (jour TEXT NOT NULL, source TEXT NOT NULL, projet TEXT NOT NULL, modele TEXT NOT NULL,
          requetes INTEGER NOT NULL DEFAULT 0, tokens_entree INTEGER NOT NULL DEFAULT 0, tokens_sortie INTEGER NOT NULL DEFAULT 0,
          unites INTEGER NOT NULL DEFAULT 0, maj TEXT, PRIMARY KEY (jour, source, projet, modele))`,
      ).run();
      tablePrete = true;
    }
    const n = (v: number) => Math.max(0, Math.round(Number(v) || 0));
    await base
      .prepare(
        `INSERT INTO conso (jour, source, projet, modele, requetes, tokens_entree, tokens_sortie, unites, maj)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (jour, source, projet, modele) DO UPDATE SET requetes = requetes + excluded.requetes,
           tokens_entree = tokens_entree + excluded.tokens_entree, tokens_sortie = tokens_sortie + excluded.tokens_sortie,
           unites = unites + excluded.unites, maj = excluded.maj`,
      )
      .bind(jourParis(), source, projet, modele.slice(0, 80), n(requetes), n(entree), n(sortie), n(unites), new Date().toISOString())
      .run();
  } catch (e) {
    console.warn("compteur_budget", String(e));
  }
}

/**
 * Compte un document réellement créé (texte à trous ou questions), avec ou sans compte : ligne « texteduc-generation ».
 * Le compteur public de numeduc.fr l'additionne. Rien pour un appel de FluxEduc : sa fiche est déjà comptée.
 */
export async function compterDocument(env: { COMPTEUR_CLE?: string }, appelant?: string | null): Promise<void> {
  if (appelant && CLES_APPELANTES.includes(appelant)) return;
  await compterConso("mistral", "texteduc-generation", 0, 0, 0, 1, (env.COMPTEUR_CLE || "").slice(0, 80));
}

/** Compte une réponse Mistral (chemin de l'API, corps envoyé, réponse JSON reçue). */
export async function compterMistral(chemin: string, envoye: unknown, recu: unknown): Promise<void> {
  if (!recu || typeof recu !== "object") return;
  const r = recu as { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number }; usage_info?: { pages_processed?: number }; pages?: unknown[] };
  const modele = String((envoye as { model?: string } | null)?.model || r.model || "inconnu");
  const pages = chemin.startsWith("/ocr") ? (r.usage_info?.pages_processed ?? (Array.isArray(r.pages) ? r.pages.length : 0)) : 0;
  generationEnCours.getStore()?.noter("mistral", modele, r.usage?.prompt_tokens, r.usage?.completion_tokens, pages);
  await compterConso("mistral", modele, r.usage?.prompt_tokens || 0, r.usage?.completion_tokens || 0, pages);
}
