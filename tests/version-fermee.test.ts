import { describe, expect, it } from 'vitest';
import { versionFermee } from '../cloudflare/worker';

const WEB = 'https://texteduc.numeduc.fr/';
const app = (chemin: string) => new URL(`https://app-texteduc.numeduc.fr${chemin}`);

describe('versionFermee', () => {
  it('ne change rien sans FERMEE_VERS (version web)', () => {
    expect(versionFermee(app('/'), {})).toBeNull();
    expect(versionFermee(app('/api/adapt'), {})).toBeNull();
  });
  it('renvoie les pages vers la version web', () => {
    const r = versionFermee(app('/aide?x=1'), { FERMEE_VERS: WEB });
    expect(r?.status).toBe(302);
    expect(r?.headers.get('Location')).toBe(WEB);
  });
  it("coupe toute l'API", async () => {
    for (const c of ['/api/adapt', '/api/ocr', '/api/grammaire', '/api/relais']) {
      const r = versionFermee(app(c), { FERMEE_VERS: WEB });
      expect(r?.status).toBe(403);
      expect(((await r?.json()) as { error: string }).error).toContain(WEB);
    }
  });
});
