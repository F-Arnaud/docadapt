// Transforme le texte (et la réponse de l'IA) en fiches prêtes à afficher, imprimer et exporter.
import type { QcmResult } from '../../shared/types';
import { block, docBlock, t, type Block, type Run, type Sheet } from '../lib/sheet';
import { findSpans, norm, paragraphs, sentences, type Span } from '../lib/text';

function runsFromSpans(text: string, spans: Span[], style: (tag: string, piece: string) => Partial<Run>): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (const s of spans) {
    if (s.start > last) runs.push(t(text.slice(last, s.start)));
    const piece = text.slice(s.start, s.end);
    runs.push(t(piece, style(s.tag, piece)));
    last = s.end;
  }
  if (last < text.length) runs.push(t(text.slice(last)));
  return runs;
}

const hintFor = (word: string, firstLetter: boolean) => (firstLetter ? word.charAt(0) : undefined);

/** Bloc « boîte à mots », dans un ordre alphabétique pour ne pas suivre l'ordre du texte. */
function wordBank(words: string[]): Block {
  const uniq = [...new Map(words.map((w) => [norm(w), w])).values()].sort((a, b) => norm(a).localeCompare(norm(b), 'fr'));
  return block('box', t('Boîte à mots : ', { bold: true }), t(uniq.join('   •   ')));
}

/** Paragraphes du texte avec des trous à la place des mots choisis. */
function blankParagraphs(text: string, words: string[], firstOnly: boolean, firstLetter: boolean) {
  const seen = new Set<string>();
  const used: string[] = [];
  const blocks = paragraphs(text).map((p) => {
    let spans = findSpans(p, words.map((value) => ({ value, tag: 'trou' })));
    // Jamais deux trous qui se suivent : il faut au moins un mot entre deux trous.
    let prevEnd = -1;
    spans = spans.filter((s) => {
      if (prevEnd >= 0 && !/[\p{L}\p{N}]/u.test(p.slice(prevEnd, s.start))) return false;
      prevEnd = s.end;
      return true;
    });
    if (firstOnly) {
      spans = spans.filter((s) => {
        const k = norm(p.slice(s.start, s.end));
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    const runs = runsFromSpans(p, spans, (_, piece) => {
      used.push(piece);
      return { blank: true, hint: hintFor(piece, firstLetter) };
    });
    return docBlock('paragraph', ...runs);
  });
  return { blocks, used };
}

export interface TrousOptions {
  firstOnly: boolean;
  wordBank: boolean;
  firstLetter: boolean;
}

export function buildTrous(title: string, text: string, keywords: string[], o: TrousOptions): Sheet {
  const { blocks, used } = blankParagraphs(text, keywords, o.firstOnly, o.firstLetter);
  return {
    title,
    blocks: [block('title', t(title)), ...(o.wordBank && used.length ? [wordBank(used)] : []), ...blocks],
  };
}

export interface QcmSheetOptions {
  includeText: boolean;
}

export function buildQcm(title: string, text: string, q: QcmResult, o: QcmSheetOptions): Sheet {
  const blocks: Block[] = [block('title', t(title))];
  if (o.includeText) {
    blocks.push(block('heading', t('Le texte')));
    for (const p of paragraphs(text)) blocks.push(docBlock('paragraph', t(p)));
  }
  let n = 1;
  if (q.qcm.length) {
    blocks.push(block('heading', t('Questions à choix multiple')));
    for (const item of q.qcm) {
      blocks.push(block('item', t(`${n++}. `, { bold: true }), t(item.question, { bold: true })));
      item.choix.forEach((c, i) => {
        // Le surlignage n'apparaît que dans le corrigé (voir le rendu).
        blocks.push(block('choice', t(c, i === item.bonne_reponse ? { correct: true } : {})));
      });
    }
  }
  if (q.questions.length) {
    blocks.push(block('heading', t('Questions de compréhension')));
    for (const item of q.questions) {
      blocks.push(block('item', t(`${n++}. `, { bold: true }), t(item.question, { bold: true })));
      blocks.push(block('answer-lines', t(item.reponse)));
    }
  }
  return { title, blocks };
}

export interface SpacingOptions {
  sentencePerLine: boolean;
  alternateColors: boolean;
  numberSentences: boolean;
}

export const ALT_COLORS = ['#1f3d7a', '#a0341b'];

export function buildSpacing(title: string, text: string, o: SpacingOptions): Sheet {
  const blocks: Block[] = [block('title', t(title))];
  let n = 0;
  for (const p of paragraphs(text)) {
    const parts = o.sentencePerLine ? sentences(p) : [p];
    for (const s of parts) {
      const color = o.alternateColors ? ALT_COLORS[n % 2] : undefined;
      n++;
      const runs: Run[] = [];
      if (o.numberSentences && o.sentencePerLine) runs.push(t(`${n}. `, { bold: true, color }));
      runs.push(t(s, { color }));
      blocks.push(docBlock('paragraph', ...runs));
    }
    // Ligne vide entre deux paragraphes pour aérer.
    if (o.sentencePerLine) blocks.push(block('paragraph'));
  }
  if (blocks.at(-1)?.runs.length === 0) blocks.pop();
  return { title, blocks };
}

export interface CompletOptions {
  /** Mots à transformer en trous (null : pas de trous). */
  keywords: string[] | null;
  trous: TrousOptions;
  spacing: SpacingOptions;
  /** Questions à ajouter après le texte (null : pas de questions). */
  qcm: QcmResult | null;
  /** Afficher le texte (on peut ne garder que les questions). */
  includeText: boolean;
}

/** Fiche « Tout-en-un » : texte aéré (avec ou sans trous), puis les questions. */
export function buildComplet(title: string, text: string, o: CompletOptions): Sheet {
  const blocks: Block[] = [block('title', t(title))];
  const words = o.keywords ?? [];
  const seen = new Set<string>();
  const used: string[] = [];
  const body: Block[] = [];
  let n = 0;
  if (o.includeText) {
    for (const p of paragraphs(text)) {
      const parts = o.spacing.sentencePerLine ? sentences(p) : [p];
      for (const s of parts) {
        const color = o.spacing.alternateColors ? ALT_COLORS[n % 2] : undefined;
        n++;
        let spans = words.length ? findSpans(s, words.map((value) => ({ value, tag: 'trou' }))) : [];
        let prevEnd = -1;
        spans = spans.filter((sp) => {
          if (prevEnd >= 0 && !/[\p{L}\p{N}]/u.test(s.slice(prevEnd, sp.start))) return false;
          if (o.trous.firstOnly) {
            const k = norm(s.slice(sp.start, sp.end));
            if (seen.has(k)) return false;
            seen.add(k);
          }
          prevEnd = sp.end;
          return true;
        });
        const runs: Run[] = [];
        if (o.spacing.numberSentences && o.spacing.sentencePerLine) runs.push(t(`${n}. `, { bold: true, color }));
        runs.push(
          ...runsFromSpans(s, spans, (_, piece) => {
            used.push(piece);
            return { blank: true, hint: hintFor(piece, o.trous.firstLetter) };
          }).map((r) => (color && !r.blank ? { ...r, color } : r)),
        );
        body.push(docBlock('paragraph', ...runs));
      }
      if (o.spacing.sentencePerLine) body.push(block('paragraph'));
    }
    if (body.at(-1)?.runs.length === 0) body.pop();
  }
  if (o.trous.wordBank && used.length) blocks.push(wordBank(used));
  if (body.length && o.qcm) blocks.push(block('heading', t('Le texte')));
  blocks.push(...body);
  if (o.qcm) blocks.push(...buildQcm(title, text, o.qcm, { includeText: false }).blocks.slice(1));
  return { title, blocks };
}
