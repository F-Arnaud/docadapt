import { describe, expect, it } from 'vitest';
import { ouvertAuTelephone } from '../cloudflare/worker';

const CODE = 'AbCdEfGhIjKlMnOpQrStUv';
const ouvert = (chemin: string, method = 'GET') => {
  const url = new URL('https://texteduc.numeduc.fr' + chemin);
  return ouvertAuTelephone(new Request(url, { method }), url);
};

describe('photo par le téléphone quand un compte est obligatoire', () => {
  it('laisse le téléphone ouvrir la page du QR code et envoyer sa photo', () => {
    expect(ouvert(`/?relais=${CODE}`)).toBe(true);
    expect(ouvert('/assets/index-abc.js')).toBe(true);
    expect(ouvert(`/api/photo/relais/${CODE}`, 'PUT')).toBe(true);
  });

  it("garde tout le reste derrière le contrôle d'accès", () => {
    expect(ouvert('/')).toBe(false);
    expect(ouvert('/?relais=x')).toBe(false);
    expect(ouvert('/api/photo/relais', 'POST')).toBe(false);
    expect(ouvert(`/api/photo/relais/${CODE}`)).toBe(false);
    expect(ouvert('/api/adapt', 'POST')).toBe(false);
    expect(ouvert('/api/adapt.js')).toBe(false);
  });
});
