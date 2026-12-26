// Contrat entre le front et la fonction /api/adapt.

export type AiKind = 'trous' | 'qcm';

export interface QcmOptions {
  niveau: string;
  nbQcm: number;
  nbQuestions: number;
}

export interface AdaptRequest {
  kind: AiKind;
  text: string;
  options?: Partial<QcmOptions & { nbMots: number }>;
}

export interface TrousResult {
  mots_cles: string[];
}

export interface QcmResult {
  qcm: { question: string; choix: string[]; bonne_reponse: number }[];
  questions: { question: string; reponse: string }[];
}

export type AdaptResult = TrousResult | QcmResult;

// Analyse grammaticale (option « Grammaire »).

/** Analyse payée une fois, puis envoyée en petits lots : son identifiant accompagne chaque lot. */
export const ENTETE_ANALYSE = 'X-TextEduc-Analyse';

/** Une phrase à analyser : ses mots, numérotés dans l'ordre du document. */
export type GrammairePhrase = { i: number; w: string }[];

export interface GrammaireRequest {
  phrases: GrammairePhrase[];
  /** Texte de chaque phrase, avec sa ponctuation (contexte pour l'analyse). */
  textes?: string[];
}

export interface GrammaireLabel {
  /** Classe grammaticale (nature). */
  nature: string;
  /** Fonction dans la phrase (vide si sans objet). */
  fonction: string;
  /** Précision, surtout pour les verbes : infinitif, temps. */
  detail: string;
}

export interface GrammaireResult {
  /** Étiquettes par numéro de mot. */
  mots: Record<number, GrammaireLabel>;
}
