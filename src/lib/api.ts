import type { AdaptRequest, GrammaireRequest, GrammaireResult } from '../../shared/types';

async function post<T>(path: string, body: unknown, entetes: Record<string, string> = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...entetes },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifiez votre connexion internet.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || `Erreur du serveur (${r.status}).`);
  return data as T;
}

/** Signalé après une lecture ou une création : le prix de la prochaine création a pu changer. */
export const PRIX_CHANGE = 'texteduc:prix';
const puisPrix = <T>(p: Promise<T>) => p.finally(() => window.dispatchEvent(new Event(PRIX_CHANGE)));

export const adapt = <T>(req: AdaptRequest) => puisPrix(post<T>('/api/adapt', req));
/** « nouveau » : remplace le document en cours ; « suite » : s'y ajoute. Le prix de la création en dépend. */
export type Import = 'nouveau' | 'suite';
const enTete = (i: Import | 'efface') => ({ 'X-TextEduc-Import': i });
export const ocr = (dataUrl: string, i: Import) => puisPrix(post<{ text: string }>('/api/ocr', { dataUrl }, enTete(i)));
/** Fichier lu dans le navigateur, ou document effacé. Un échec n'empêche pas de continuer. */
export const signalerImport = (i: Import | 'efface') => puisPrix(post('/api/import', {}, enTete(i))).catch(() => undefined);

/** Prix de la prochaine création (texte à trous ou questions) ; lectures : documents importés depuis la dernière. */
export interface Prix {
  prix: number;
  lectures: number;
  nom: [string, string];
}
export async function lirePrix(): Promise<Prix | null> {
  const r = await fetch('/api/prix').catch(() => null);
  const p = r?.ok ? await r.json().catch(() => null) : null;
  return p?.prix > 0 && Array.isArray(p.nom) ? p : null;
}
export const grammaire = (req: GrammaireRequest) => post<GrammaireResult>('/api/grammaire', req);
