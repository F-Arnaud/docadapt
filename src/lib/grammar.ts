// Option « Grammaire » : analyse de la nature et de la fonction des mots du document.
import type { GrammaireLabel, GrammairePhrase } from '../../shared/types';
import { grammaire } from './api';
import type { Block, Run, Sheet } from './sheet';
import { norm, paragraphs, sentences, tokenize } from './text';

export type Labels = Record<number, GrammaireLabel>;

export interface GrammarView {
  labels: Labels;
  nature: boolean;
  fonction: boolean;
  /** « tous » : étiquettes sur tous les mots ; « clic » : seulement sur les mots touchés. */
  mode: 'tous' | 'clic';
  revealed: Set<number>;
  onToggle: (i: number) => void;
}

/** Un « mot » au sens de la grammaire : les mots et les élisions (l', d', qu'…). */
const isGramWord = (tk: { text: string; word: boolean }) => tk.word || /['’]$/.test(tk.text);

/** Les phrases du document, avec chaque mot numéroté dans l'ordre du texte. */
export function docPhrases(text: string): GrammairePhrase[] {
  let i = 0;
  const out: GrammairePhrase[] = [];
  for (const p of paragraphs(text)) {
    for (const s of sentences(p)) {
      const words = tokenize(s).filter(isGramWord).map((tk) => ({ i: i++, w: tk.text }));
      if (words.length) out.push(words);
    }
  }
  return out;
}

/** Regroupe les phrases en lots d'au plus `max` mots (une phrase n'est jamais coupée, sauf si elle est trop longue). */
export function chunkPhrases(phrases: GrammairePhrase[], max = 150): GrammairePhrase[][] {
  const chunks: GrammairePhrase[][] = [];
  let cur: GrammairePhrase[] = [];
  let n = 0;
  for (const p of phrases) {
    const parts: GrammairePhrase[] = [];
    for (let k = 0; k < p.length; k += max) parts.push(p.slice(k, k + max));
    for (const part of parts) {
      if (n + part.length > max && cur.length) {
        chunks.push(cur);
        cur = [];
        n = 0;
      }
      cur.push(part);
      n += part.length;
    }
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

export const MAX_WORDS = 1500;
/** Résultats déjà obtenus, par texte (y compris partiels, pour ne relancer que ce qui manque). */
const cache = new Map<string, Labels>();

export interface AnalyzeResult {
  labels: Labels;
  truncated: boolean;
  /** Nombre de lots qui n'ont pas pu être analysés. */
  failed: number;
}

/**
 * Analyse le document par petits lots envoyés en parallèle ; `onPartial` reçoit les étiquettes
 * au fur et à mesure pour les afficher sans attendre la fin. Chaque lot est réessayé une fois.
 */
export async function analyze(
  text: string,
  onProgress?: (done: number, total: number) => void,
  onPartial?: (labels: Labels) => void,
): Promise<AnalyzeResult> {
  const all = docPhrases(text);
  let count = 0;
  const kept: GrammairePhrase[] = [];
  for (const p of all) {
    if (count + p.length > MAX_WORDS) break;
    kept.push(p);
    count += p.length;
  }
  const truncated = kept.length < all.length;
  const labels: Labels = { ...(cache.get(text) ?? {}) };
  const chunks = chunkPhrases(kept, 40).filter((c) => c.flat().some((m) => !labels[m.i]));
  let done = 0;
  let failed = 0;
  onProgress?.(0, chunks.length);
  if (chunks.length) onPartial?.({ ...labels });
  const queue = [...chunks];
  let lastError: unknown;
  const worker = async () => {
    while (queue.length) {
      const c = queue.shift()!;
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          Object.assign(labels, (await grammaire({ phrases: c })).mots);
          ok = true;
        } catch (e) {
          lastError = e;
        }
      }
      if (!ok) failed++;
      cache.set(text, { ...labels });
      onPartial?.({ ...labels });
      onProgress?.(++done, chunks.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, chunks.length) }, worker));
  if (chunks.length && failed === chunks.length) throw lastError;
  return { labels, truncated, failed };
}

/**
 * Découpe les morceaux de texte du document en mots portant leur numéro (gi),
 * pour pouvoir afficher l'étiquette grammaticale de chacun.
 * On suit le texte dans l'ordre et on se recale si un mot ne correspond pas (numéro de phrase, etc.).
 */
export function annotateSheet(sheet: Sheet, text: string): Sheet {
  const words = docPhrases(text).flat();
  let pos = 0;
  const match = (w: string): number | undefined => {
    const k = norm(w);
    for (let j = pos; j < Math.min(words.length, pos + 4); j++) {
      if (norm(words[j].w) === k) {
        pos = j + 1;
        return words[j].i;
      }
    }
    return undefined;
  };
  const annotateRun = (r: Run): Run[] => {
    if (r.blank) {
      // Un trou peut contenir plusieurs mots : on garde le numéro du premier.
      const first = tokenize(r.text).find(isGramWord);
      const gi = first ? match(first.text) : undefined;
      tokenize(r.text).filter(isGramWord).slice(1).forEach((tk) => match(tk.text));
      return [{ ...r, gi }];
    }
    const out: Run[] = [];
    let buf = '';
    for (const tk of tokenize(r.text)) {
      if (!isGramWord(tk)) {
        buf += tk.text;
        continue;
      }
      const gi = match(tk.text);
      if (gi === undefined) {
        buf += tk.text;
        continue;
      }
      if (buf) out.push({ ...r, text: buf });
      buf = '';
      out.push({ ...r, text: tk.text, gi });
    }
    if (buf) out.push({ ...r, text: buf });
    return out;
  };
  const blocks: Block[] = sheet.blocks.map((b) => (b.doc ? { ...b, runs: b.runs.flatMap(annotateRun) } : b));
  return { ...sheet, blocks };
}

/** Abréviations scolaires pour les étiquettes. */
const NATURE_ABBR: [RegExp, string][] = [
  [/^nom propre/, 'nom propre'],
  [/^nom/, 'nom'],
  [/^déterminant|^det/, 'dét.'],
  [/^adjectif/, 'adj.'],
  [/^pronom/, 'pron.'],
  [/^auxiliaire/, 'aux.'],
  [/^verbe/, 'verbe'],
  [/^adverbe/, 'adv.'],
  [/^préposition/, 'prép.'],
  [/^conjonction de coordination/, 'conj. coord.'],
  [/^conjonction de subordination/, 'conj. sub.'],
  [/^conjonction/, 'conj.'],
  [/^interjection/, 'interj.'],
  [/^nombre/, 'nombre'],
];

export const natureShort = (n: string) => NATURE_ABBR.find(([re]) => re.test(n))?.[1] ?? n;
export const fonctionShort = (f: string) =>
  f
    .replace(/^noyau de la phrase$/i, '')
    .replace(/^complément du nom$/i, 'C. du nom')
    .replace(/^attribut du sujet$/i, 'attribut')
    .replace(/^complément circonstanciel/i, 'CC')
    .replace(/^CC de /, 'CC ');

/** Couleur par nature (code couleur habituel en classe). */
export function natureColor(n: string): string {
  if (/^nom/.test(n)) return '#1565c0';
  if (/^verbe|^auxiliaire/.test(n)) return '#c62828';
  if (/^déterminant/.test(n)) return '#7b1fa2';
  if (/^adjectif/.test(n)) return '#2e7d32';
  if (/^pronom/.test(n)) return '#ef6c00';
  if (/^adverbe/.test(n)) return '#00838f';
  return '#5d4037';
}

/** Texte de l'étiquette selon ce qu'on veut afficher. */
export function labelText(l: GrammaireLabel, nature: boolean, fonction: boolean): string[] {
  const out: string[] = [];
  if (nature) out.push(natureShort(l.nature));
  if (fonction && l.fonction && fonctionShort(l.fonction)) out.push(fonctionShort(l.fonction));
  return out;
}

export const LEGENDE = [
  ['nom', '#1565c0'],
  ['verbe', '#c62828'],
  ['déterminant', '#7b1fa2'],
  ['adjectif', '#2e7d32'],
  ['pronom', '#ef6c00'],
  ['adverbe', '#00838f'],
  ['autres', '#5d4037'],
] as const;
