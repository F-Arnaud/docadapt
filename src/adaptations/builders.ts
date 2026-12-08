// Transforme le texte (et la réponse de l'IA) en fiches prêtes à afficher, imprimer et exporter.
import type { DicteeResult, QcmResult } from '../../shared/types';
import { block, t, type Block, type Run, type Sheet } from '../lib/sheet';
import { findDefinitionSpans, findSpans, norm, paragraphs, sentences, type Span } from '../lib/text';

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
    return block('paragraph', ...runs);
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
  const consigne = block('paragraph', t('Consigne : ', { bold: true }), t(o.wordBank ? 'complète le texte avec les mots de la boîte à mots.' : 'complète le texte avec les mots qui manquent.'));
  return {
    title,
    blocks: [block('title', t(title)), consigne, ...(o.wordBank && used.length ? [wordBank(used)] : []), ...blocks],
  };
}

export interface DicteeSheetOptions {
  wordBank: boolean;
  firstLetter: boolean;
}

export function buildDictee(d: DicteeResult, o: DicteeSheetOptions): Sheet {
  const { blocks, used } = blankParagraphs(d.texte, d.mots_a_trouver, false, o.firstLetter);
  return {
    title: d.titre,
    blocks: [
      block('title', t(d.titre)),
      block('paragraph', t('Consigne : ', { bold: true }), t('écoute la dictée et écris les mots qui manquent.')),
      ...(o.wordBank && used.length ? [wordBank(used)] : []),
      ...blocks,
    ],
  };
}

export interface QcmSheetOptions {
  includeText: boolean;
}

export function buildQcm(title: string, text: string, q: QcmResult, o: QcmSheetOptions): Sheet {
  const blocks: Block[] = [block('title', t(title))];
  if (o.includeText) {
    blocks.push(block('heading', t('Le texte')));
    for (const p of paragraphs(text)) blocks.push(block('paragraph', t(p)));
  }
  let n = 1;
  if (q.qcm.length) {
    blocks.push(block('heading', t('Questions à choix multiple')));
    blocks.push(block('paragraph', t('Consigne : ', { bold: true }), t('coche la bonne réponse.')));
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
    blocks.push(block('paragraph', t('Consigne : ', { bold: true }), t('réponds par une phrase.')));
    for (const item of q.questions) {
      blocks.push(block('item', t(`${n++}. `, { bold: true }), t(item.question, { bold: true })));
      blocks.push(block('answer-lines', t(item.reponse)));
    }
  }
  return { title, blocks };
}

export interface GrasOptions {
  bold: string[];
  definitions: string[];
}

export function buildGras(title: string, text: string, o: GrasOptions): Sheet {
  const blocks = paragraphs(text).map((p) => {
    const defs = findDefinitionSpans(p, o.definitions, 'def');
    const runs: Run[] = [];
    let last = 0;
    const pushPlain = (s: string) => {
      const spans = findSpans(s, o.bold.map((value) => ({ value, tag: 'b' })));
      runs.push(...runsFromSpans(s, spans, () => ({ bold: true })));
    };
    for (const d of defs) {
      if (d.start > last) pushPlain(p.slice(last, d.start));
      const inner = p.slice(d.start, d.end);
      const spans = findSpans(inner, o.bold.map((value) => ({ value, tag: 'b' })));
      runs.push(...runsFromSpans(inner, spans, () => ({ bold: true })).map((r) => ({ ...r, highlight: true })));
      last = d.end;
    }
    if (last < p.length) pushPlain(p.slice(last));
    return block('paragraph', ...runs);
  });
  return {
    title,
    blocks: [
      block('title', t(title)),
      block('box', t('Les mots importants', { bold: true }), t(' sont en gras. '), t('Les définitions à retenir', { highlight: true }), t(' sont surlignées.')),
      ...blocks,
    ],
  };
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
      blocks.push(block('paragraph', ...runs));
    }
    // Ligne vide entre deux paragraphes pour aérer.
    if (o.sentencePerLine) blocks.push(block('paragraph'));
  }
  if (blocks.at(-1)?.runs.length === 0) blocks.pop();
  return { title, blocks };
}
