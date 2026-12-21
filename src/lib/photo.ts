// Photo d'une page : chargement, repérage de la feuille, redressement. Même fonctionnement que Scan Manuscrit (NumEduc).

export type Point = [number, number];
/** Coins de la page dans l'ordre : haut gauche, haut droit, bas droit, bas gauche (pixels de la photo). */
export type Coins = [Point, Point, Point, Point];

const MAX_SOURCE = 3000; // côté max de la photo gardée en mémoire
const MAX_SORTIE = 2000; // côté max de la page envoyée à la lecture

export const borne = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Ouvre une image (orientation de l'appareil respectée) dans un canvas de 3000 px au plus. */
export async function chargerImage(fichier: Blob): Promise<HTMLCanvasElement> {
  let img: ImageBitmap | HTMLImageElement | null = null;
  try {
    img = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(fichier);
    img = await new Promise<HTMLImageElement | null>((ok) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ok(null);
      i.src = url;
    });
  }
  if (!img) throw new Error("Cette image n'a pas pu être ouverte. Essayez une photo au format JPEG ou PNG.");
  const w = img.width;
  const h = img.height;
  const k = Math.min(1, MAX_SOURCE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export const toutLImage = (c: { width: number; height: number }): Coins => [
  [0, 0],
  [c.width, 0],
  [c.width, c.height],
  [0, c.height],
];

/**
 * Repère la feuille (zone claire la plus grande) sur une version réduite de la photo.
 * Renvoie null si la feuille n'a pas été trouvée.
 */
export function reperePage(c: HTMLCanvasElement): Coins | null {
  const k = Math.min(1, 320 / Math.max(c.width, c.height));
  const w = Math.max(1, Math.round(c.width * k));
  const h = Math.max(1, Math.round(c.height * k));
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const ctx = t.getContext('2d')!;
  ctx.drawImage(c, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const gris = new Uint8Array(w * h);
  const histo = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) {
    const v = ((d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000) | 0;
    gris[i] = v;
    histo[v]++;
  }
  // Seuil d'Otsu : sépare la feuille (claire) du fond.
  const total = w * h;
  let somme = 0, sB = 0, wB = 0, meilleur = 0, seuil = 128;
  for (let i = 0; i < 256; i++) somme += i * histo[i];
  for (let i = 0; i < 256; i++) {
    wB += histo[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sB += i * histo[i];
    const mB = sB / wB, mF = (somme - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > meilleur) {
      meilleur = v;
      seuil = i;
    }
  }
  // Plus grande zone claire d'un seul tenant.
  const clair = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) clair[i] = gris[i] > seuil ? 1 : 0;
  const vu = new Int32Array(w * h).fill(-1);
  let meilleurId = -1, meilleureTaille = 0;
  const pile: number[] = [];
  for (let i = 0, id = 0; i < w * h; i++) {
    if (!clair[i] || vu[i] >= 0) continue;
    let taille = 0;
    pile.push(i);
    vu[i] = id;
    while (pile.length) {
      const p = pile.pop()!;
      taille++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && clair[p - 1] && vu[p - 1] < 0) { vu[p - 1] = id; pile.push(p - 1); }
      if (x < w - 1 && clair[p + 1] && vu[p + 1] < 0) { vu[p + 1] = id; pile.push(p + 1); }
      if (y > 0 && clair[p - w] && vu[p - w] < 0) { vu[p - w] = id; pile.push(p - w); }
      if (y < h - 1 && clair[p + w] && vu[p + w] < 0) { vu[p + w] = id; pile.push(p + w); }
    }
    if (taille > meilleureTaille) {
      meilleureTaille = taille;
      meilleurId = id;
    }
    id++;
  }
  const part = meilleureTaille / (w * h);
  if (part < 0.12 || part > 0.97) return null;
  let hg: Point = [0, 0], hd: Point = [0, 0], bd: Point = [0, 0], bg: Point = [0, 0];
  let s1 = Infinity, s2 = -Infinity, s3 = -Infinity, s4 = -Infinity;
  for (let i = 0; i < w * h; i++) {
    if (vu[i] !== meilleurId) continue;
    const x = i % w, y = (i / w) | 0;
    if (x + y < s1) { s1 = x + y; hg = [x, y]; }
    if (x - y > s2) { s2 = x - y; hd = [x, y]; }
    if (x + y > s3) { s3 = x + y; bd = [x, y]; }
    if (y - x > s4) { s4 = y - x; bg = [x, y]; }
  }
  return [hg, hd, bd, bg].map(([x, y]) => [(x + 0.5) / k, (y + 0.5) / k]) as Coins;
}

/** Cadre par défaut quand la feuille n'est pas repérée : presque toute l'image. */
export function cadreParDefaut(c: { width: number; height: number }): Coins {
  const m = 0.03;
  return [
    [c.width * m, c.height * m],
    [c.width * (1 - m), c.height * m],
    [c.width * (1 - m), c.height * (1 - m)],
    [c.width * m, c.height * (1 - m)],
  ];
}

/** Tourne la photo d'un quart de tour vers la droite ; les coins suivent. */
export function tourner(source: HTMLCanvasElement, coins: Coins): { source: HTMLCanvasElement; coins: Coins } {
  const t = document.createElement('canvas');
  t.width = source.height;
  t.height = source.width;
  const ctx = t.getContext('2d')!;
  ctx.translate(t.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(source, 0, 0);
  return { source: t, coins: tournerCoins(coins, source.height) };
}

/** (x, y) → (H − y, x), et l'ordre des coins tourne d'un cran. */
export function tournerCoins(coins: Coins, hauteur: number): Coins {
  const c = coins.map(([x, y]) => [hauteur - y, x] as Point);
  return [c[3], c[0], c[1], c[2]];
}

/** Homographie (8 coefficients) telle que vers ≈ H(de). */
export function homographie(de: Point[], vers: Point[]): number[] {
  const A: number[][] = [];
  const B: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = de[i], [u, v] = vers[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    [B[c], B[piv]] = [B[piv], B[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}

/** Étire les niveaux : fond plus blanc, écriture plus foncée. */
export function ameliorer(o: Uint8ClampedArray) {
  const histo = new Array(256).fill(0), n = o.length / 4;
  for (let i = 0; i < o.length; i += 4) histo[((o[i] * 299 + o[i + 1] * 587 + o[i + 2] * 114) / 1000) | 0]++;
  let bas = 0, haut = 255, cumul = 0;
  for (let v = 0; v < 256; v++) { cumul += histo[v]; if (cumul > n * 0.01) { bas = v; break; } }
  cumul = 0;
  for (let v = 255; v >= 0; v--) { cumul += histo[v]; if (cumul > n * 0.25) { haut = v; break; } }
  if (haut - bas < 20) return;
  const f = 255 / (haut - bas);
  for (let i = 0; i < o.length; i += 4) for (let c = 0; c < 3; c++) o[i + c] = borne((o[i + c] - bas) * f, 0, 255);
}

/** Redresse la page (perspective) à partir des quatre coins. */
export function redresser(source: HTMLCanvasElement, coins: Coins, lisibilite: boolean): HTMLCanvasElement {
  const d = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(d(coins[0], coins[1]), d(coins[3], coins[2]));
  let H = Math.max(d(coins[0], coins[3]), d(coins[1], coins[2]));
  const k = Math.min(1, MAX_SORTIE / Math.max(W, H));
  W = Math.max(50, Math.round(W * k));
  H = Math.max(50, Math.round(H * k));
  const h = homographie([[0, 0], [W, 0], [W, H], [0, H]], coins);
  const sw = source.width, sh = source.height;
  const src = source.getContext('2d')!.getImageData(0, 0, sw, sh).data;
  const sortie = document.createElement('canvas');
  sortie.width = W;
  sortie.height = H;
  const ctx = sortie.getContext('2d')!;
  const img = ctx.createImageData(W, H), o = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const z = h[6] * x + h[7] * y + 1;
      const sx = borne((h[0] * x + h[1] * y + h[2]) / z, 0, sw - 1.001);
      const sy = borne((h[3] * x + h[4] * y + h[5]) / z, 0, sh - 1.001);
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const j = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        o[j + c] = (src[i00 + c] * (1 - fx) + src[i10 + c] * fx) * (1 - fy) + (src[i01 + c] * (1 - fx) + src[i11 + c] * fx) * fy;
      }
      o[j + 3] = 255;
    }
  }
  if (lisibilite) ameliorer(o);
  ctx.putImageData(img, 0, 0);
  return sortie;
}

/** JPEG d'au plus 1,8 Mo (limite du relais téléphone → ordinateur) : on réduit la taille puis la qualité. */
export async function photoReduite(fichier: Blob): Promise<Blob> {
  const c0 = await chargerImage(fichier);
  for (const [cote, qualite] of [[2600, 0.85], [2200, 0.8], [1800, 0.75], [1400, 0.7]] as const) {
    const k = Math.min(1, cote / Math.max(c0.width, c0.height));
    const c = document.createElement('canvas');
    c.width = Math.round(c0.width * k);
    c.height = Math.round(c0.height * k);
    c.getContext('2d')!.drawImage(c0, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', qualite));
    if (b && b.size <= 1_800_000) return b;
  }
  throw new Error('Photo trop lourde.');
}
