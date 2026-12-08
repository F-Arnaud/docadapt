import type { GrammaireLabel, GrammairePhrase } from '../../shared/types.js';

/** Petits lots : la réponse doit arriver en quelques secondes. */
export const MAX_MOTS = 60;

/** Modèle pour l'analyse : bon compromis précision / vitesse (réglable avec MISTRAL_GRAMMAR_MODEL). */
export const GRAMMAIRE_MODEL = () => process.env.MISTRAL_GRAMMAR_MODEL || 'mistral-medium-latest';

export const GRAMMAIRE_SYSTEM = `Tu es un professeur de français qui fait l'analyse grammaticale de phrases selon la terminologie de l'Éducation nationale (école et collège). Tu réponds uniquement avec un objet JSON compact, sans texte autour.`;

// Codes courts pour une réponse rapide.
export const NATURES: Record<string, string> = {
  N: 'nom commun', NP: 'nom propre', D: 'déterminant', A: 'adjectif', P: 'pronom', V: 'verbe', AUX: 'auxiliaire',
  ADV: 'adverbe', PREP: 'préposition', CC: 'conjonction de coordination', CS: 'conjonction de subordination',
  I: 'interjection', NB: 'nombre',
};
export const FONCTIONS: Record<string, string> = {
  S: 'sujet', COD: 'COD', COI: 'COI', COS: 'COS', ATS: 'attribut du sujet', ATO: 'attribut du COD',
  CN: 'complément du nom', EP: 'épithète', APP: 'apposition', CAG: "complément d'agent",
  CCL: 'CC de lieu', CCT: 'CC de temps', CCM: 'CC de manière', CCC: 'CC de cause', CCB: 'CC de but',
  CCMO: 'CC de moyen', CC: 'CC', V: 'noyau de la phrase',
};
const list = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join(', ');

export function buildGrammairePrompt(phrases: GrammairePhrase[], textes: string[] = []): string {
  const blocs = phrases
    .map((p, k) => `Phrase : « ${textes[k]?.trim() || p.map((m) => m.w).join(' ').replace(/ ([,.;:!?»)])/g, '$1').replace(/(['’]) /g, '$1')} »\nMots : ${p.map((m) => `${m.i}:${m.w}`).join(' ')}`)
    .join('\n\n');
  return `Fais l'analyse grammaticale de chaque mot numéroté (numéro:mot), en lisant d'abord la phrase entière pour comprendre le sens.

${blocs}

Pour chaque numéro, donne [numéro, nature, fonction, verbe] avec ces codes :
- nature : ${list(NATURES)}.
- fonction, seulement pour le mot noyau d'un groupe qui a une fonction (sinon "") : ${list(FONCTIONS)}.
- verbe : pour un verbe conjugué, « infinitif, temps » (ex. « tenir, passé simple ») ; pour un participe passé, « participe passé de … » ; sinon "".

Règles importantes :
- Un titre ou un nom commun devant un nom propre (« Maître Corbeau », « Monsieur du Corbeau ») est un nom commun (N), jamais un déterminant.
- Les mots comme « Hé », « Oh », « Ah », « Hélas », « Bonjour » employés seuls pour interpeller sont des interjections (I).
- Un participe passé employé sans auxiliaire pour qualifier un nom (« un arbre perché », « Renard, alléché ») est un adjectif (A), fonction EP ou APP, avec « participe passé de … » en verbe.
- Avec un auxiliaire (« a mangé »), l'auxiliaire est AUX et le participe est V.
- l', d', qu'… : nature du mot élidé (l' devant un nom = D, l' devant un verbe = P).
- Les déterminants, prépositions et conjonctions n'ont pas de fonction.
- Donne une réponse pour CHAQUE numéro, sans en oublier. En cas de doute sur une fonction, mets "".

Exemple : « Maître Corbeau, sur un arbre perché, tenait un fromage. »
{"m":[[0,"N","S",""],[1,"NP","APP",""],[2,"PREP","",""],[3,"D","",""],[4,"N","CCL",""],[5,"A","EP","participe passé de percher"],[6,"V","V","tenir, imparfait"],[7,"D","",""],[8,"N","COD",""]]}

Format : {"m":[[numéro,"nature","fonction","verbe"], ...]}`;
}

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const decode = (code: string, table: Record<string, string>) => table[code.toUpperCase()] ?? code.toLowerCase();

export function normalizeGrammaire(raw: unknown, valid: Set<number>): Record<number, GrammaireLabel> {
  const out: Record<number, GrammaireLabel> = {};
  const r = raw as { m?: unknown; mots?: unknown };
  const items = Array.isArray(r?.m) ? r.m : Array.isArray(r?.mots) ? r.mots : [];
  for (const m of items as any[]) {
    // Format compact [i, n, f, d] ou objet {i, n, f, d}.
    const [i0, n0, f0, d0] = Array.isArray(m) ? m : [m?.i, m?.n ?? m?.nature, m?.f ?? m?.fonction, m?.d ?? m?.detail];
    const i = typeof i0 === 'number' ? i0 : Number(i0);
    if (!valid.has(i)) continue;
    const n = s(n0);
    if (!n) continue;
    let f = s(f0);
    if (/^(aucune?|néant|-|none)$/i.test(f)) f = '';
    out[i] = { nature: decode(n, NATURES), fonction: f ? (FONCTIONS[f.toUpperCase()] ?? f) : '', detail: s(d0) };
  }
  return out;
}
