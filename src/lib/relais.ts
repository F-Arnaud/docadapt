// « Prendre une photo » depuis un ordinateur : la photo est prise avec le téléphone (même principe que Scan Manuscrit).
// L'ordinateur ouvre un relais et affiche son adresse en QR code ; le téléphone ouvre cette adresse,
// prend la photo et l'envoie ; l'ordinateur la relève toutes les 2 secondes.

export const CODE_RELAIS = /^[A-Za-z0-9_-]{22}$/;
const API = '/api/photo/relais';

export const adresseRelais = (code: string) => `${location.origin}/?relais=${code}`;

/** Code du relais si cette page a été ouverte par le QR code (côté téléphone). */
export function codeRelaisDeLaPage(): string | null {
  const c = new URLSearchParams(location.search).get('relais');
  return c && CODE_RELAIS.test(c) ? c : null;
}

/** Ordinateur avec souris : « Prendre une photo » propose le téléphone. */
export const surOrdinateur = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches;

async function erreurDe(rep: Response, defaut: string): Promise<Error> {
  const d = await rep.json().catch(() => ({}));
  return new Error(d?.error?.message || defaut);
}

export async function ouvrirRelais(): Promise<string> {
  const rep = await fetch(API, { method: 'POST' });
  if (!rep.ok) throw await erreurDe(rep, 'Le QR code n’a pas pu être préparé.');
  const d = await rep.json().catch(() => ({}));
  if (!CODE_RELAIS.test(d.code || '')) throw new Error('Le QR code n’a pas pu être préparé.');
  return d.code;
}

/** Photo arrivée (Blob), null si pas encore, 'expire' si le relais n'existe plus. */
export async function releverPhoto(code: string): Promise<Blob | null | 'expire'> {
  const rep = await fetch(`${API}/${code}`, { cache: 'no-store' });
  if (rep.status === 404) return 'expire';
  if (rep.status === 200) return rep.blob();
  return null;
}

export async function envoyerPhoto(code: string, photo: Blob): Promise<void> {
  const rep = await fetch(`${API}/${code}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: photo });
  if (!rep.ok) throw await erreurDe(rep, 'L’envoi n’a pas abouti.');
}
