import { describe, expect, it } from 'vitest';
import { homographie, tournerCoins, type Coins } from '../src/lib/photo';

describe('photo', () => {
  it('homographie : retrouve les quatre coins', () => {
    const de: Coins = [[0, 0], [100, 0], [100, 150], [0, 150]];
    const vers: Coins = [[12, 30], [210, 8], [240, 330], [20, 300]];
    const h = homographie(de, vers);
    de.forEach(([x, y], i) => {
      const z = h[6] * x + h[7] * y + 1;
      expect((h[0] * x + h[1] * y + h[2]) / z).toBeCloseTo(vers[i][0], 6);
      expect((h[3] * x + h[4] * y + h[5]) / z).toBeCloseTo(vers[i][1], 6);
    });
  });
  it('tourner : les coins suivent la photo', () => {
    // Photo 400 × 300, page entière : après un quart de tour, la photo fait 300 × 400.
    const c = tournerCoins([[0, 0], [400, 0], [400, 300], [0, 300]], 300);
    expect(c).toEqual([[0, 0], [300, 0], [300, 400], [0, 400]]);
  });
});
