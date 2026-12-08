// Outils de découpage et de repérage dans le texte.

export interface Token {
  text: string;
  word: boolean;
}

// Les élisions (l', d', qu'…) sont séparées du mot qui suit : « l'atmosphère » → « l' » + « atmosphère ».
const ELISION = /^(?:jusqu|lorsqu|puisqu|quoiqu|qu|[jlmntsdc])['’]$/i;
const WORD = /(?:jusqu|lorsqu|puisqu|quoiqu|qu|[jlmntsdc])['’](?=\p{L})|[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/giu;

/** Découpe en mots et séparateurs ; joindre tous les tokens redonne le texte d'origine. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), word: false });
    out.push({ text: m[0], word: !ELISION.test(m[0]) });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), word: false });
  return out;
}

/**
 * Minuscules sans accents, en gardant exactement la même longueur que l'entrée
 * (indispensable pour reporter les positions trouvées sur le texte d'origine).
 */
export const norm = (s: string) => {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '’') {
      out += "'";
      continue;
    }
    const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    out += base.length === 1 ? base : c;
  }
  return out;
};

/** Découpe un texte en paragraphes (lignes vides ou retours à la ligne). */
export function paragraphs(text: string): string[] {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}

const ABBREV = /(?:\b(?:M|Mme|Mlle|Dr|St|Ste|av|J\.-C|p|etc|cf|ex|env|n°)\.)$/i;

/** Découpe un paragraphe en phrases, en évitant les abréviations courantes. */
export function sentences(paragraph: string): string[] {
  const parts: string[] = [];
  const re = /[^.!?…]+(?:[.!?…]+["»”)]*|$)/g;
  let buf = '';
  for (const m of paragraph.matchAll(re)) {
    const piece = m[0];
    if (!piece.trim()) continue;
    buf += piece;
    if (ABBREV.test(buf.trim()) || /\b\d+\.$/.test(buf.trim()) && /^\s*\d/.test(paragraph.slice((m.index ?? 0) + piece.length))) continue;
    parts.push(buf.trim());
    buf = '';
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

export interface Span {
  start: number;
  end: number;
  tag: string;
}

/**
 * Cherche chaque expression dans le texte (insensible à la casse et aux accents,
 * mots entiers) et renvoie des intervalles sans chevauchement.
 * Les expressions les plus longues sont prioritaires.
 */
export function findSpans(text: string, phrases: { value: string; tag: string }[], firstOnly = false): Span[] {
  const n = norm(text);
  const spans: Span[] = [];
  const sorted = [...phrases].filter((p) => p.value.trim()).sort((a, b) => b.value.length - a.value.length);
  for (const p of sorted) {
    const needle = norm(p.value.trim());
    let from = 0;
    while (from <= n.length) {
      const i = n.indexOf(needle, from);
      if (i < 0) break;
      const end = i + needle.length;
      const before = i === 0 ? '' : n[i - 1];
      const after = end >= n.length ? '' : n[end];
      const boundary = !/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after);
      const overlaps = spans.some((s) => i < s.end && end > s.start);
      if (boundary && !overlaps) {
        spans.push({ start: i, end, tag: p.tag });
        if (firstOnly) break;
      }
      from = i + 1;
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/**
 * Comme findSpans, mais tolère une définition légèrement reformulée par l'IA :
 * si le texte exact n'est pas trouvé, cherche la phrase du document qui partage le plus de mots.
 */
export function findDefinitionSpans(text: string, defs: string[], tag: string): Span[] {
  const exact = findSpans(text, defs.map((value) => ({ value, tag })));
  const found = new Set(exact.map((s) => norm(text.slice(s.start, s.end))));
  const spans = [...exact];
  const sentenceRanges: { start: number; end: number; words: Set<string> }[] = [];
  const re = /[^.!?…\n]+[.!?…]*/g;
  for (const m of text.matchAll(re)) {
    const start = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    const s = m[0].trim();
    if (!s) continue;
    sentenceRanges.push({ start, end: start + s.length, words: new Set(tokenize(norm(s)).filter((t) => t.word).map((t) => t.text)) });
  }
  for (const d of defs) {
    if (found.has(norm(d.trim()))) continue;
    const words = tokenize(norm(d)).filter((t) => t.word).map((t) => t.text);
    if (words.length < 3) continue;
    let best: (typeof sentenceRanges)[number] | null = null;
    let bestScore = 0;
    for (const r of sentenceRanges) {
      const score = words.filter((w) => r.words.has(w)).length / words.length;
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
    if (best && bestScore >= 0.7 && !spans.some((s) => best!.start < s.end && best!.end > s.start)) {
      spans.push({ start: best.start, end: best.end, tag });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

const STOP = new Set(
  norm(
    "le la les un une des du de d l au aux et ou ni mais donc or car que qui quoi dont où ce cet cette ces son sa ses leur leurs mon ma mes ton ta tes notre nos votre vos il elle ils elles on nous vous je tu se s y en ne pas plus moins très bien aussi comme dans par pour sur sous avec sans entre vers chez est sont était étaient être avoir a ont avait avaient fait faire peut peuvent tout tous toute toutes autre autres même cela ça celui celle ceux celles lors après avant alors ainsi encore déjà quand si non oui puis enfin parce lorsque chaque plusieurs certains certaines deux trois",
  ).split(' '),
);

/**
 * Retire les noms propres d'une liste de mots-clés : mots qui, dans le texte,
 * n'apparaissent qu'avec une majuscule ailleurs qu'en début de phrase.
 */
export function withoutProperNouns(words: string[], text: string): string[] {
  return words.filter((w) => {
    if (w.charAt(0) === w.charAt(0).toLowerCase()) return true;
    const re = new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu');
    for (const m of text.matchAll(re)) {
      const start = (m.index ?? 0) + m[1].length;
      const before = text.slice(0, start).replace(/[ \t\u00a0]+$/, '');
      // En début de phrase ou de ligne, la majuscule ne prouve rien…
      if (before && !/[.!?…:«\n]$/.test(before)) return false;
      // …sauf devant un autre mot à majuscule (« Maître Corbeau »).
      if (/^[ \u00a0]+\p{Lu}/u.test(text.slice(start + w.length))) return false;
    }
    return true;
  });
}

/** Choix rapide (sans appel au serveur) : mots longs et répétés, hors mots outils et noms propres. */
export function guessKeywords(text: string, count: number): string[] {
  const freq = new Map<string, { word: string; n: number }>();
  for (const tk of tokenize(text)) {
    if (!tk.word || tk.text.length < 5 || /^\d+$/.test(tk.text)) continue;
    const k = norm(tk.text);
    if (STOP.has(k)) continue;
    const e = freq.get(k) ?? { word: tk.text, n: 0 };
    e.n += 1;
    freq.set(k, e);
  }
  const ranked = [...freq.values()]
    .sort((a, b) => b.n * Math.log(b.word.length) - a.n * Math.log(a.word.length))
    .map((e) => e.word);
  return withoutProperNouns(ranked, text).slice(0, count);
}
