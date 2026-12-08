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
