import type { AdaptRequest, GrammaireRequest, GrammaireResult } from '../../shared/types';

async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifiez votre connexion internet.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || `Erreur du serveur (${r.status}).`);
  return data as T;
}

export const adapt = <T>(req: AdaptRequest) => post<T>('/api/adapt', req);
export const ocr = (dataUrl: string) => post<{ text: string }>('/api/ocr', { dataUrl });
export const grammaire = (req: GrammaireRequest) => post<GrammaireResult>('/api/grammaire', req);
