import { useEffect, useState } from 'react';
import { ENTETE_PAGES } from '../../shared/pages';
import { ENTETE_ANALYSE } from '../../shared/types';
import type { AdaptRequest, GrammaireRequest, GrammaireResult } from '../../shared/types';

async function post<T>(path: string, body: unknown, enTetes: Record<string, string> = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...enTetes },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifiez votre connexion internet.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || data.message || `Erreur du serveur (${r.status}).`), { status: r.status });
  return data as T;
}

/** Signalé après un document validé ou une création : le prix de la suite a pu changer. */
const PRIX_CHANGE = 'texteduc:prix';
const puisPrix = <T>(p: Promise<T>) => p.finally(() => window.dispatchEvent(new Event(PRIX_CHANGE)));

export const adapt = <T>(req: AdaptRequest) => puisPrix(post<T>('/api/adapt', req));
const enTetePages = (pages?: number): Record<string, string> => (pages ? { [ENTETE_PAGES]: String(pages) } : {});
export const ocr = (dataUrl: string, pages?: number) => puisPrix(post<{ text: string }>('/api/ocr', { dataUrl }, enTetePages(pages)));
/** Document lu dans le navigateur : prend son prix, comme un document lu par l'IA. */
export const validerDocument = (pages?: number) => puisPrix(post('/api/document', {}, enTetePages(pages)));

export interface Prix {
  /** Prix d'un document (par tranche de 5 pages), ou d'une création sans document. */
  prix: number;
  nom: [string, string];
  /** Prix de l'analyse grammaticale, par page de texte. */
  grammaire: number;
  /** Participant à une formation : rien à payer, solde affiché par ∞. */
  illimite?: boolean;
  /** La prochaine création est comprise avec les documents déjà validés. */
  comprise: boolean;
  /** Solde de la personne ; null s'il ne peut pas la bloquer. */
  reste: number | null;
}
export const enCredits = (p: Prix, n: number) => `${n} ${p.nom[n > 1 ? 1 : 0]}`;

/** Le solde change aussi dans les autres applications : relu au retour sur la page, puis toutes les 30 s. */
const relirePrix = () => {
  if (!document.hidden) window.dispatchEvent(new Event(PRIX_CHANGE));
};
if (typeof window !== 'undefined') {
  window.addEventListener('focus', relirePrix);
  document.addEventListener('visibilitychange', relirePrix);
  setInterval(relirePrix, 30_000);
}

/** Prix tenu à jour ; null si le serveur ne le donne pas ou si tout est gratuit : rien n'est alors affiché. */
export function usePrix(): Prix | null {
  const [prix, setPrix] = useState<Prix | null>(null);
  useEffect(() => {
    const relire = async () => {
      const r = await fetch('/api/prix').catch(() => null);
      if (!r?.ok) return; // réseau coupé : on garde le dernier prix connu
      const p = await r.json().catch(() => null);
      setPrix((p?.prix > 0 || p?.grammaire > 0 || p?.illimite) && Array.isArray(p.nom) ? p : null);
    };
    void relire();
    window.addEventListener(PRIX_CHANGE, relire);
    return () => window.removeEventListener(PRIX_CHANGE, relire);
  }, []);
  return prix;
}
/** Prend le prix de l'analyse d'un texte, selon ses pages, et rend son identifiant. */
export const ouvrirAnalyse = async (pages: number) => (await puisPrix(post<{ id: string }>('/api/grammaire/ouvrir', {}, enTetePages(pages)))).id;
/** Rien n'a pu être analysé : les crédits sont rendus. */
export const annulerAnalyse = (id: string) => puisPrix(post('/api/grammaire/annuler', {}, { [ENTETE_ANALYSE]: id }));
export const grammaire = (req: GrammaireRequest, analyse: string) => post<GrammaireResult>('/api/grammaire', req, { [ENTETE_ANALYSE]: analyse });
