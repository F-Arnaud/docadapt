export type AdaptationId = 'trous' | 'qcm' | 'aeration';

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
  { id: 'qcm', icon: '✅', name: 'QCM et compréhension', description: 'Questions à choix multiple et questions ouvertes, avec le corrigé.', ai: true, hasAnswers: true },
  { id: 'aeration', icon: '🔊', name: 'Écouter', description: 'Le texte lu à voix haute, phrase par phrase, avec une mise en page aérée.', ai: false, hasAnswers: false },
];
