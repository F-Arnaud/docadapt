import type { AdaptRequest } from '../../shared/types';

const CODE_KEY = 'docadapt.accessCode';
export const getAccessCode = () => localStorage.getItem(CODE_KEY) ?? '';
export const setAccessCode = (c: string) => localStorage.setItem(CODE_KEY, c);

async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-access-code': getAccessCode() },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Pas de connexion au serveur. Vérifiez votre connexion internet.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Erreur du serveur (${r.status}).`);
  return data as T;
}

export const adapt = <T>(req: AdaptRequest) => post<T>('/api/adapt', req);
export const ocr = (dataUrl: string) => post<{ text: string }>('/api/ocr', { dataUrl });
