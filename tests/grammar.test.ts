import { describe, expect, it } from 'vitest';
import { buildSpacing, buildTrous } from '../src/adaptations/builders';
import { annotateSheet, chunkPhrases, docPhrases, fonctionShort, mesurer, natureShort } from '../src/lib/grammar';
import { buildGrammairePrompt, normalizeGrammaire } from '../api/_lib/grammaire';

const TEXTE = "Le chat mange la souris. L'enfant regarde le ciel bleu.\nIl pleut.";

describe('grammaire', () => {
  it('numérote les mots, élisions comprises', () => {
    const p = docPhrases(TEXTE);
    expect(p).toHaveLength(3);
    expect(p[1].map((m) => m.w)).toEqual(["L'", 'enfant', 'regarde', 'le', 'ciel', 'bleu']);
    expect(p[2][0]).toEqual({ i: 11, w: 'Il' });
  });
  it('compte les pages à payer, sans les élisions', () => {
    const mesure = (n: number) => mesurer(Array.from({ length: n / 10 }, () => 'Le chat noir de l’école mange dix belles petites souris.').join(' '));
    expect(mesurer(TEXTE)).toEqual({ mots: 12, pages: 1, truncated: false });
    expect(mesure(500)).toMatchObject({ mots: 500, pages: 1 });
    expect(mesure(510)).toMatchObject({ mots: 510, pages: 2 });
    expect(mesure(5000)).toMatchObject({ pages: 3, truncated: true });
  });
  it('regroupe les phrases en lots', () => {
    const chunks = chunkPhrases(docPhrases(TEXTE), 7);
    expect(chunks.map((c) => c.flat().length)).toEqual([5, 6, 2]);
  });
  it('relie les mots de la fiche aux numéros, y compris les trous et les numéros de phrase', () => {
    const trous = annotateSheet(buildTrous('T', TEXTE, ['souris'], { firstOnly: false, wordBank: false, firstLetter: false }), TEXTE);
    const runs = trous.blocks.filter((b) => b.doc).flatMap((b) => b.runs);
    expect(runs.find((r) => r.blank)?.gi).toBe(4);
    expect(runs.find((r) => r.text === 'enfant')?.gi).toBe(6);
    const aere = annotateSheet(buildSpacing('T', TEXTE, { sentencePerLine: true, numberSentences: true, alternateColors: false }), TEXTE);
    const r2 = aere.blocks.filter((b) => b.doc).flatMap((b) => b.runs);
    expect(r2.find((r) => r.text === 'pleut')?.gi).toBe(12);
    expect(r2.find((r) => r.text.startsWith('1'))?.gi).toBeUndefined();
  });
  it('nettoie la réponse et ignore les numéros inconnus', () => {
    const out = normalizeGrammaire({ m: [[0, 'D', '', ''], [1, 'N', 'S', ''], [2, 'V', 'V', 'manger, présent'], [99, 'N', '', '']] }, new Set([0, 1, 2]));
    expect(out[0]).toEqual({ nature: 'déterminant', fonction: '', detail: '' });
    expect(out[1]).toEqual({ nature: 'nom commun', fonction: 'sujet', detail: '' });
    expect(out[2].detail).toBe('manger, présent');
    expect(out[99]).toBeUndefined();
    const old = normalizeGrammaire({ mots: [{ i: 0, n: 'Déterminant', f: 'aucune' }] }, new Set([0]));
    expect(old[0]).toEqual({ nature: 'déterminant', fonction: '', detail: '' });
  });
  it('abrège les étiquettes', () => {
    expect(natureShort('déterminant')).toBe('dét.');
    expect(natureShort('nom commun')).toBe('nom');
    expect(fonctionShort('CC de lieu')).toBe('CC lieu');
    expect(fonctionShort('noyau de la phrase')).toBe('');
  });
  it('le prompt liste les mots numérotés', () => {
    expect(buildGrammairePrompt(docPhrases('Le chat dort.'))).toContain('0:Le 1:chat 2:dort');
    expect(buildGrammairePrompt(docPhrases('Le chat dort.'), ['Le chat dort.'])).toContain('Phrase : « Le chat dort. »');
  });
});

import { withoutProperNouns } from '../src/lib/text';

describe('texte à trous plus lisible', () => {
  const FABLE = "Maître Corbeau, sur un arbre perché,\nTenait en son bec un fromage.\nMaître Renard, par l'odeur alléché,\nLui tint à peu près ce langage.";
  it('retire les noms propres', () => {
    expect(withoutProperNouns(['Corbeau', 'Maître', 'fromage', 'Tenait'], FABLE)).toEqual(['fromage', 'Tenait']);
  });
  it('jamais deux trous de suite', () => {
    const s = buildTrous('T', FABLE, ['arbre', 'perché', 'fromage', 'bec'], { firstOnly: false, wordBank: false, firstLetter: false });
    const blanks = s.blocks.flatMap((b) => b.runs).filter((r) => r.blank).map((r) => r.text);
    expect(blanks).toEqual(['arbre', 'bec', 'fromage']);
  });
});
