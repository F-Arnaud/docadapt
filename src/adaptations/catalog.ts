export type AdaptationId = 'trous' | 'dictee' | 'qcm' | 'gras' | 'aeration';

export interface Adaptation {
  id: AdaptationId;
  icon: string;
  name: string;
  description: string;
  ai: boolean;
  hasAnswers: boolean;
}

export const ADAPTATIONS: Adaptation[] = [
  { id: 'trous', icon: '🧩', name: 'Texte à trous', description: 'Les mots-clés du cours deviennent des trous, avec une boîte à mots si besoin.', ai: true, hasAnswers: true },
  { id: 'dictee', icon: '🎧', name: 'Dictée à trous', description: "L'IA écrit une dictée à partir du document. Lecture à voix haute intégrée.", ai: true, hasAnswers: true },
  { id: 'qcm', icon: '✅', name: 'QCM et compréhension', description: 'Questions à choix multiple et questions ouvertes, avec le corrigé.', ai: true, hasAnswers: true },
  { id: 'gras', icon: '🖍️', name: 'Mots importants et définitions', description: 'Mots importants en gras, définitions surlignées.', ai: true, hasAnswers: false },
  { id: 'aeration', icon: '↕️', name: 'Texte aéré', description: 'Une phrase par ligne, interlignage, police et espacements adaptés.', ai: false, hasAnswers: false },
];
