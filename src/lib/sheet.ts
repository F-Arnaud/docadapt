// Modèle de document commun : affiché à l'écran, imprimé et exporté en Word.

export interface Run {
  text: string;
  bold?: boolean;
  highlight?: boolean;
  /** Trou à compléter : le texte est la réponse, affichée seulement dans le corrigé. */
  blank?: boolean;
  /** Indice affiché dans le trou (première lettre, etc.). */
  hint?: string;
  /** Couleur du texte (ex. alternance de couleurs par phrase). */
  color?: string;
  /** Bonne réponse d'un QCM : mise en évidence seulement dans le corrigé. */
  correct?: boolean;
  /** Numéro du mot dans le document (option Grammaire). */
  gi?: number;
}

export type BlockKind = 'title' | 'heading' | 'paragraph' | 'item' | 'choice' | 'answer-lines' | 'box';

export interface Block {
  kind: BlockKind;
  runs: Run[];
  /** Bloc qui reprend le texte du document (analysable par l'option Grammaire). */
  doc?: boolean;
}

export interface Sheet {
  title: string;
  blocks: Block[];
}

export interface Layout {
  font: string;
  size: number; // pt
  lineHeight: number; // multiple
  letterSpacing: number; // em
  wordSpacing: number; // em
  paragraphSpacing: number; // em après chaque bloc
}

export const DEFAULT_LAYOUT: Layout = {
  font: 'Arial',
  size: 14,
  lineHeight: 1.8,
  letterSpacing: 0.05,
  wordSpacing: 0.2,
  paragraphSpacing: 0.8,
};

export const FONTS = ['Lexend', 'Arial', 'Verdana', 'Tahoma', 'Century Gothic', 'Comic Sans MS', 'OpenDyslexic'];

export const t = (text: string, extra: Partial<Run> = {}): Run => ({ text, ...extra });
export const block = (kind: BlockKind, ...runs: Run[]): Block => ({ kind, runs });
export const docBlock = (kind: BlockKind, ...runs: Run[]): Block => ({ kind, runs, doc: true });

/** Longueur visuelle d'un trou : assez pour écrire à la main, sans révéler la longueur exacte. */
export function blankWidth(answer: string): number {
  return Math.max(8, Math.min(22, Math.round(answer.length * 1.4) + 4));
}
