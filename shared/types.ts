// Contrat entre le front et la fonction /api/adapt.

export type AiKind = 'trous' | 'dictee' | 'qcm' | 'gras';

export interface DicteeOptions {
  niveau: string; // ex. « CM2 », « 6e »
  longueur: 'courte' | 'moyenne' | 'longue';
  nbTrous: number;
  focus: string; // ex. « accords sujet-verbe, homophones a/à »
}

export interface QcmOptions {
  niveau: string;
  nbQcm: number;
  nbQuestions: number;
}

export interface AdaptRequest {
  kind: AiKind;
  text: string;
  options?: Partial<DicteeOptions & QcmOptions & { nbMots: number }>;
}

export interface TrousResult {
  mots_cles: string[];
}

export interface DicteeResult {
  titre: string;
  texte: string;
  mots_a_trouver: string[];
}

export interface QcmResult {
  qcm: { question: string; choix: string[]; bonne_reponse: number }[];
  questions: { question: string; reponse: string }[];
}

export interface GrasResult {
  mots_importants: string[];
  definitions: string[];
}

export type AdaptResult = TrousResult | DicteeResult | QcmResult | GrasResult;
