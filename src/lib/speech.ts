// Lecture à voix haute avec la synthèse vocale du navigateur (gratuite, hors ligne sur la plupart des appareils).

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

function frenchVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('fr'));
  return voices.find((v) => v.lang === 'fr-FR' && /google|natural|premium|enhanced|amélie|thomas|audrey/i.test(v.name)) ?? voices.find((v) => v.lang === 'fr-FR') ?? voices[0];
}

/** Lit une liste de morceaux à la suite. Renvoie une fonction pour arrêter. */
export function speak(parts: string[], rate: number, onPart?: (i: number) => void, onEnd?: () => void): () => void {
  const synth = window.speechSynthesis;
  synth.cancel();
  let stopped = false;
  const voice = frenchVoice();
  const next = (i: number) => {
    if (stopped) return;
    if (i >= parts.length) return onEnd?.();
    const u = new SpeechSynthesisUtterance(parts[i]);
    u.lang = 'fr-FR';
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onstart = () => onPart?.(i);
    u.onend = () => next(i + 1);
    u.onerror = () => onEnd?.();
    synth.speak(u);
  };
  next(0);
  return () => {
    stopped = true;
    synth.cancel();
    onEnd?.();
  };
}

/** Découpe une phrase de dictée en groupes de souffle (virgules, points-virgules, deux-points). */
export function breathGroups(sentence: string): string[] {
  return sentence
    .split(/(?<=[,;:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
