import { describe, expect, it } from 'vitest';
import { buildComplet, buildQcm, buildSpacing, buildTrous } from '../src/adaptations/builders';
import { joinLines } from '../src/lib/importFile';
import { findDefinitionSpans, findSpans, guessKeywords, sentences, tokenize } from '../src/lib/text';
import { normalize } from '../api/_lib/prompts';

const COURS = `La photosynthèse est le processus par lequel les plantes fabriquent leur matière.
Les plantes utilisent la lumière du Soleil, l'eau et le dioxyde de carbone. Elles rejettent de l'oxygène.
La chlorophylle est le pigment vert des feuilles.`;

describe('texte', () => {
  it('tokenize redonne le texte d’origine', () => {
    expect(tokenize(COURS).map((t) => t.text).join('')).toBe(COURS);
  });
  it('sépare les élisions', () => {
    expect(tokenize("l'atmosphère").filter((t) => t.word).map((t) => t.text)).toEqual(['atmosphère']);
    expect(tokenize('arc-en-ciel').filter((t) => t.word).map((t) => t.text)).toEqual(['arc-en-ciel']);
  });
  it('trouve les mots entiers sans tenir compte des accents ni de la casse', () => {
    const s = findSpans('Les plantes et la plante.', [{ value: 'plante', tag: 'x' }]);
    expect(s).toHaveLength(1);
    expect(s[0].start).toBe(18);
    expect(findSpans('Café et Café', [{ value: 'CAFÉ', tag: 'x' }].map((x) => x)).length).toBeGreaterThan(0);
    expect(findSpans('Photosynthèse', [{ value: 'photosynthese', tag: 'x' }])).toHaveLength(1);
  });
  it('découpe les phrases sans couper les abréviations', () => {
    expect(sentences('M. Dupont arrive. Il pleut ! Vraiment ?')).toEqual(['M. Dupont arrive.', 'Il pleut !', 'Vraiment ?']);
  });
  it('retrouve une définition légèrement reformulée', () => {
    const p = 'La chlorophylle est le pigment vert des feuilles. Elle capte la lumière.';
    const s = findDefinitionSpans(p, ['La chlorophylle est un pigment vert des feuilles'], 'def');
    expect(p.slice(s[0].start, s[0].end)).toBe('La chlorophylle est le pigment vert des feuilles.');
  });
  it('propose des mots-clés sans IA', () => {
    expect(guessKeywords(COURS, 3)).toContain('plantes');
  });
  it('recolle les lignes d’un PDF', () => {
    expect(joinLines(['Les plantes fabri-', 'quent leur matière.', 'Ensuite'])).toBe('Les plantes fabriquent leur matière.\nEnsuite');
  });
});

describe('fiches', () => {
  it('texte à trous avec boîte à mots', () => {
    const s = buildTrous('Cours', COURS, ['photosynthèse', 'chlorophylle', 'plantes'], { firstOnly: true, wordBank: true, firstLetter: false });
    const blanks = s.blocks.flatMap((b) => b.runs).filter((r) => r.blank);
    expect(blanks.map((r) => r.text)).toEqual(['photosynthèse', 'plantes', 'chlorophylle']);
    expect(s.blocks.some((b) => b.kind === 'box')).toBe(true);
  });
  it('une phrase par ligne', () => {
    const s = buildSpacing('Cours', COURS, { sentencePerLine: true, alternateColors: true, numberSentences: false });
    expect(s.blocks.filter((b) => b.runs.length).length).toBe(5);
  });
  it('QCM avec bonne réponse marquée', () => {
    const q = normalize('qcm', { qcm: [{ question: 'Q ?', choix: ['a', 'b', 'c'], bonne_reponse: 7 }], questions: [{ question: 'Pourquoi ?', reponse: 'Parce que.' }] });
    const s = buildQcm('Cours', COURS, q as never, { includeText: false });
    expect(s.blocks.filter((b) => b.kind === 'choice')[0].runs[0].correct).toBe(true);
    expect(s.blocks.some((b) => b.kind === 'answer-lines')).toBe(true);
  });
  it('tout-en-un : texte aéré avec trous, puis questions', () => {
    const q = normalize('qcm', { qcm: [{ question: 'Q ?', choix: ['a', 'b'], bonne_reponse: 0 }], questions: [] });
    const s = buildComplet('Cours', COURS, {
      keywords: ['photosynthèse', 'chlorophylle', 'plantes'],
      trous: { firstOnly: true, wordBank: true, firstLetter: false },
      spacing: { sentencePerLine: true, alternateColors: true, numberSentences: true },
      qcm: q as never,
      includeText: true,
    });
    const blanks = s.blocks.flatMap((b) => b.runs).filter((r) => r.blank);
    expect(blanks.map((r) => r.text)).toEqual(['photosynthèse', 'plantes', 'chlorophylle']);
    expect(blanks.every((r) => !r.color)).toBe(true);
    expect(s.blocks.filter((b) => b.kind === 'box').length).toBe(1);
    expect(s.blocks.filter((b) => b.kind === 'heading').map((b) => b.runs[0].text)).toEqual(['Le texte', 'Questions à choix multiple']);
    expect(s.blocks.find((b) => b.doc)?.runs[0].text).toBe('1. ');
  });
  it('tout-en-un sans option : le texte seul', () => {
    const s = buildComplet('Cours', COURS, {
      keywords: null,
      trous: { firstOnly: false, wordBank: true, firstLetter: false },
      spacing: { sentencePerLine: false, alternateColors: false, numberSentences: false },
      qcm: null,
      includeText: true,
    });
    expect(s.blocks.map((b) => b.kind)).toEqual(['title', 'paragraph', 'paragraph', 'paragraph']);
  });
});
