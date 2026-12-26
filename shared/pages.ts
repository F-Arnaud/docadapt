/** Un document importé prend son prix par tranche entamée de 5 pages (Arnaud, 26/12/2026). */
export const PAGES_PAR_TRANCHE = 5;
/** Nombre de pages d'un PDF, compté par le navigateur avant l'envoi. Une photo ou un fichier sans pages n'en envoie pas. */
export const ENTETE_PAGES = 'X-TextEduc-Pages';

/** Nombre de pages annoncé ; null s'il manque ou n'est pas un entier de 1 à 9999. */
export function lirePages(valeur: string | null | undefined): number | null {
  return /^[1-9]\d{0,3}$/.test(valeur ?? '') ? Number(valeur) : null;
}
export const tranches = (pages: number | null | undefined) => Math.ceil((pages ?? 1) / PAGES_PAR_TRANCHE);

/** Grammaire : un texte n'a pas de pages, on compte 500 mots par page ; toute page entamée est due. */
export const MOTS_PAR_PAGE = 500;
export const pagesDeTexte = (mots: number) => Math.max(1, Math.ceil(mots / MOTS_PAR_PAGE));
