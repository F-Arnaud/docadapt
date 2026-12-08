import type { GrammaireLabel, GrammairePhrase } from '../../shared/types.js';

export const MAX_MOTS = 220;

export const GRAMMAIRE_SYSTEM = `Tu es un professeur de français qui fait l'analyse grammaticale de phrases selon la terminologie grammaticale de l'Éducation nationale (école et collège). Tu réponds uniquement avec un objet JSON valide, sans texte autour ni bloc de code.`;

const NATURES = [
  'nom commun', 'nom propre', 'déterminant', 'adjectif', 'pronom', 'verbe', 'auxiliaire',
  'adverbe', 'préposition', 'conjonction de coordination', 'conjonction de subordination', 'interjection', 'nombre',
];
const FONCTIONS = [
  'sujet', 'COD', 'COI', 'COS', 'attribut du sujet', 'attribut du COD', 'complément du nom', 'épithète', 'apposition',
  "complément d'agent", 'complément de l’adjectif', 'CC de lieu', 'CC de temps', 'CC de manière', 'CC de cause',
  'CC de but', 'CC de moyen', 'CC de conséquence', 'CC de condition', 'CC', 'noyau de la phrase',
];

export function buildGrammairePrompt(phrases: GrammairePhrase[]): string {
  const lignes = phrases.map((p, k) => `Phrase ${k + 1} : ${p.map((m) => `${m.i}=${m.w}`).join(' ')}`).join('\n');
  return `Analyse chaque mot des phrases ci-dessous. Chaque mot est précédé de son numéro (numéro=mot). Les phrases peuvent continuer d'une ligne à l'autre ; tiens compte du sens.

${lignes}

Pour chaque numéro, donne :
- "n" : la classe grammaticale (nature), parmi : ${NATURES.join(', ')}. Pour « l' », « d' », « qu' »… donne la nature du mot élidé (déterminant, pronom, préposition, conjonction…).
- "f" : la fonction, seulement pour le mot noyau d'un groupe qui a une fonction (le nom ou le pronom noyau du groupe sujet, COD, COI, CC…, l'adjectif épithète ou attribut, le nom complément du nom…), parmi : ${FONCTIONS.join(', ')}. Pour le verbe conjugué principal, mets "noyau de la phrase". Laisse "" pour les déterminants, prépositions, conjonctions et les mots sans fonction propre.
- "d" : pour un verbe ou un auxiliaire, l'infinitif et le temps (ex. « manger, présent de l'indicatif ») ; pour un participe passé, « participe passé de … » ; sinon "".

Sois rigoureux : n'invente pas de fonction en cas de doute, laisse "" plutôt.
Format : {"mots": [{"i": 1, "n": "déterminant", "f": "", "d": ""}, ...]} avec une entrée pour chaque numéro.`;
}

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function normalizeGrammaire(raw: unknown, valid: Set<number>): Record<number, GrammaireLabel> {
  const out: Record<number, GrammaireLabel> = {};
  const list = (raw as { mots?: unknown })?.mots;
  if (!Array.isArray(list)) return out;
  for (const m of list as any[]) {
    const i = typeof m?.i === 'number' ? m.i : Number(m?.i);
    if (!valid.has(i)) continue;
    const nature = s(m?.n ?? m?.nature).toLowerCase();
    if (!nature) continue;
    let fonction = s(m?.f ?? m?.fonction);
    if (/^(aucune?|néant|-|none)$/i.test(fonction)) fonction = '';
    out[i] = { nature, fonction, detail: s(m?.d ?? m?.detail) };
  }
  return out;
}
