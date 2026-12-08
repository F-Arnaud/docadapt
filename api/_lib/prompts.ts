import type { AdaptRequest, QcmResult, TrousResult } from '../../shared/types.js';
import { HttpError } from './http.js';

const MAX_CHARS = 30000;

const BASE = `Tu es un enseignant spécialisé qui adapte des supports de cours en français pour des élèves ayant un PAP (troubles dys : dyslexie, dysorthographie, dyspraxie, troubles de l'attention). Tu réponds uniquement avec un objet JSON valide, sans texte autour.`;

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
      const n = int(o.nbMots, 12, 3, 40);
      return {
        system: BASE,
        user: `${doc}\n\nChoisis environ ${n} mots-clés de ce cours à transformer en trous : notions essentielles, vocabulaire spécifique, noms propres importants, dates clés. Évite les mots outils et les mots trop fréquents. Chaque mot-clé doit apparaître EXACTEMENT tel quel dans le document (même orthographe, même accord). Préfère des mots simples aux expressions longues (3 mots maximum).\nFormat : {"mots_cles": ["...", "..."]}`,
      };
    }
    case 'qcm': {
      const niveau = str(o.niveau, 'cycle 3') || 'cycle 3';
      const nq = int(o.nbQcm, 5, 0, 15);
      const no = int(o.nbQuestions, 3, 0, 10);
      return {
        system: BASE,
        user: `${doc}\n\nCrée des questions de compréhension sur ce document pour un élève de niveau ${niveau} ayant un PAP : ${nq} questions à choix multiple (3 choix courts, une seule bonne réponse) puis ${no} questions ouvertes courtes. Formule des questions brèves, une idée par question, avec un vocabulaire simple et dans l'ordre du texte. Les réponses doivent se trouver dans le document.\nFormat : {"qcm": [{"question": "...", "choix": ["...", "...", "..."], "bonne_reponse": 0}], "questions": [{"question": "...", "reponse": "réponse attendue"}]}\n(bonne_reponse est l'indice du bon choix, à partir de 0)`,
      };
    }
    default:
      throw new HttpError(400, "Type d'adaptation inconnu.");
  }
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
          return { question: str(q?.question), choix, bonne_reponse: b >= 0 && b < choix.length ? b : 0 };
        })
        .filter((q) => q.question && q.choix.length >= 2);
      const questions = (Array.isArray(r.questions) ? r.questions : [])
        .map((q: any) => ({ question: str(q?.question), reponse: str(q?.reponse) }))
        .filter((q) => q.question);
      return { qcm, questions };
    }
  }
}
