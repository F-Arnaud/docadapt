import type { AdaptRequest, QcmResult, TrousResult } from '../../shared/types.js';
import { HttpError } from './http.js';

const MAX_CHARS = 30000;

const BASE = `Tu es un professeur expérimenté de l'Éducation nationale, spécialiste des élèves à besoins éducatifs particuliers (PAP : dyslexie, dysorthographie, dyspraxie, troubles de l'attention). Tu rédiges des exercices comme dans un manuel scolaire français ou une fiche d'enseignant : un français correct, clair et soutenu sans être compliqué, sans anglicisme ni familiarité, avec la ponctuation française. Tu réponds uniquement avec un objet JSON valide, sans texte autour ni bloc de code.`;

/** Repères de langue selon le niveau choisi. */
function niveauGuide(niveau: string): string {
  const n = niveau.toLowerCase();
  if (/^(cp|ce1)$/.test(n)) return 'phrases de 10 mots au plus, mots très courants, une seule information par question, pas de négation';
  if (/^(ce2|cm1|cm2)$/.test(n)) return 'phrases de 15 mots au plus, vocabulaire courant ; les mots du cours sont gardés tels quels, les autres mots difficiles sont évités';
  if (/^(6e|5e)$/.test(n)) return 'phrases simples, vocabulaire du collège, termes disciplinaires du cours';
  if (/^(4e|3e)$/.test(n)) return 'phrases claires, vocabulaire précis de la discipline, quelques questions qui demandent de justifier';
  if (/lyc/.test(n)) return 'formulations rigoureuses, vocabulaire disciplinaire, questions qui peuvent demander d’expliquer ou de justifier';
  return 'phrases simples et vocabulaire courant';
}

const QCM_EXEMPLES = `Exemples de bonnes formulations (sur un autre texte, à ne pas recopier) :
- QCM : « Quel pigment donne leur couleur verte aux feuilles ? » ; choix : « La chlorophylle », « L'oxygène », « La sève ».
- QCM : « D'après le texte, pourquoi les plantes ont-elles besoin de lumière ? » ; choix : « Pour fabriquer leur matière », « Pour se protéger du froid », « Pour attirer les insectes ».
- Question ouverte : « Cite les trois éléments dont la plante a besoin pour fabriquer sa matière. » ; réponse : « La plante a besoin de lumière, d'eau et de dioxyde de carbone. »
- Question ouverte : « Explique avec tes mots ce qu'est la photosynthèse. » ; réponse : « C'est la façon dont la plante fabrique sa propre matière grâce à la lumière. »
À éviter : « La chlorophylle elle sert à quoi ? » (oral, mal construit), « Vrai ou faux : ... » (ce n'est pas un QCM à trois choix), « Que dit le texte ? » (trop vague), « Lequel n'est pas... ? » (négation piège), « Toutes les réponses » ou « Aucune réponse » parmi les choix.`;

const str = (v: unknown, d = '') => (typeof v === 'string' ? v.trim() : d);
const strList = (v: unknown) =>
  Array.isArray(v) ? v.map((x) => str(x)).filter((x) => x.length > 0) : [];
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === 'number' ? Math.round(v) : d;
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : d));
};

export function buildPrompt(req: AdaptRequest): { system: string; user: string } {
  const text = req.text.slice(0, MAX_CHARS);
  const o = req.options ?? {};
  const doc = `Document de l'enseignant :\n"""\n${text}\n"""`;
  switch (req.kind) {
    case 'trous': {
      const nbMotsTexte = (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
      // Environ un trou pour 12 mots, sans dépasser le nombre demandé.
      const n = Math.min(int(o.nbMots, 12, 3, 40), Math.max(3, Math.round(nbMotsTexte / 12)));
      return {
        system: BASE,
        user: `${doc}\n\nChoisis au plus ${n} mots de ce document à transformer en trous, comme le ferait un professeur pour vérifier que l'élève a retenu l'essentiel : notions essentielles, vocabulaire spécifique de la discipline, mots porteurs de sens.

Règles :
- Un seul mot par trou (pas d'expression), recopié EXACTEMENT tel qu'il apparaît dans le document (même orthographe, même accord).
- Jamais deux trous qui se suivent : entre deux mots choisis, il doit rester au moins trois mots du texte. Au plus un trou par groupe de mots et par vers ou ligne courte.
- Pas de noms propres (personnages, lieux, titres comme « Maître Corbeau »), pas de mots outils (articles, pronoms, prépositions, conjonctions, auxiliaires), pas de mots qu'on ne peut pas retrouver grâce au sens de la phrase.
- Répartis les trous sur tout le texte.
Format : {"mots_cles": ["...", "..."]}`,
      };
    }
    case 'qcm': {
      const niveau = str(o.niveau, 'cycle 3') || 'cycle 3';
      const nq = int(o.nbQcm, 5, 0, 15);
      const no = int(o.nbQuestions, 3, 0, 10);
      return {
        system: BASE,
        user: `${doc}

Rédige des questions de compréhension sur ce document pour un élève de ${niveau} ayant un PAP : ${[nq ? `${nq} questions à choix multiple` : '', no ? `${no} questions ouvertes` : ''].filter(Boolean).join(' puis ')}.${!nq ? ' Ne rédige aucun QCM ("qcm": []).' : ''}${!no ? ' Ne rédige aucune question ouverte ("questions": []).' : ''}

Règles de rédaction :
- Langue adaptée au niveau ${niveau} : ${niveauGuide(niveau)}.
- Chaque question est une phrase complète et grammaticalement correcte, qui commence par une majuscule. Une question directe se termine par « ? » et utilise l'inversion du sujet ou un mot interrogatif (« Quel… ? », « Pourquoi… ? », « Où… ? », « Que fait… ? »), jamais la tournure orale (« C'est quoi… ? », « Il fait quoi… ? »). Une consigne est à l'impératif, à la 2e personne du singulier (« Cite… », « Relève… », « Explique… ») et se termine par un point.
- L'élève est tutoyé, de façon cohérente dans toute la fiche.
- Une seule idée par question, dans l'ordre du texte. Les réponses se trouvent dans le document ; ne demande rien qui n'y figure pas.
- QCM : exactement 3 choix courts, de même nature et de longueur proche, qui commencent par une majuscule, sans point final. Un seul choix est juste ; les deux autres sont plausibles mais clairement faux d'après le texte. Varie la position de la bonne réponse.
- Questions ouvertes : questions qui demandent de citer, relever, expliquer ou justifier, adaptées au niveau. La réponse attendue est rédigée comme une phrase complète, telle qu'un bon élève l'écrirait.

${QCM_EXEMPLES}

Format : {"qcm": [{"question": "...", "choix": ["...", "...", "..."], "bonne_reponse": 0}], "questions": [{"question": "...", "reponse": "..."}]}
(bonne_reponse est l'indice du bon choix, à partir de 0)`,
      };
    }
    default:
      throw new HttpError(400, "Type d'adaptation inconnu.");
  }
}

/** Typographie française : majuscule initiale, espaces insécables avant ? ! ; : et dans les guillemets. */
export function frTypo(s: string, end?: 'question' | 'none'): string {
  let t = s.replace(/\s+/g, ' ').trim();
  if (!t) return t;
  t = t.charAt(0).toLocaleUpperCase('fr') + t.slice(1);
  t = t.replace(/\s*([?!;:])(?=\s|$)/g, '\u00a0$1');
  t = t.replace(/«\s*/g, '«\u00a0').replace(/\s*»/g, '\u00a0»');
  t = t.replace(/\s+([.,])/g, '$1');
  if (end === 'none') t = t.replace(/\.$/, '');
  if (end === 'question' && !/[?.!…]$/.test(t)) t += /^(qu|quel|quelle|quels|quelles|pourquoi|comment|où|quand|combien|est-ce|qui|que|à quoi|de quoi|dans quel|en quelle)\b/i.test(t) ? '\u00a0?' : '.';
  return t;
}

/** Valide et nettoie la réponse de l'IA selon le type d'adaptation. */
export function normalize(kind: AdaptRequest['kind'], raw: unknown): TrousResult | QcmResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  switch (kind) {
    case 'trous':
      return { mots_cles: strList(r.mots_cles) };
    case 'qcm': {
      const qcm = (Array.isArray(r.qcm) ? r.qcm : [])
        .map((q: any) => {
          const choix = strList(q?.choix);
          const b = typeof q?.bonne_reponse === 'number' ? q.bonne_reponse : 0;
          return {
            question: frTypo(str(q?.question), 'question'),
            choix: choix.map((c) => frTypo(c, 'none')),
            bonne_reponse: b >= 0 && b < choix.length ? b : 0,
          };
        })
        .filter((q) => q.question && q.choix.length >= 2);
      const questions = (Array.isArray(r.questions) ? r.questions : [])
        .map((q: any) => ({ question: frTypo(str(q?.question), 'question'), reponse: frTypo(str(q?.reponse)) }))
        .filter((q) => q.question);
      return { qcm, questions };
    }
  }
}
