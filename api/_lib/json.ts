// Extraction robuste du JSON renvoyé par le modèle.

/** Le contenu d'un message Mistral peut être une chaîne ou une liste de morceaux (texte, réflexion…). */
export function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c: any) => {
        if (typeof c === 'string') return c;
        if (c?.type === 'text' && typeof c.text === 'string') return c.text;
        return ''; // on ignore les morceaux de « réflexion » (thinking) et autres
      })
      .join('');
  }
  return '';
}

/** Ferme les chaînes, tableaux et objets laissés ouverts par une réponse coupée. */
function repairTruncated(s: string): string {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  let lastSafe = -1; // position après le dernier élément complet
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      stack.pop();
      lastSafe = i + 1;
    } else if (c === ',') lastSafe = i;
  }
  if (!stack.length && !inStr) return s;
  // On coupe au dernier élément complet, puis on referme ce qui est ouvert.
  let cut = lastSafe > 0 ? s.slice(0, lastSafe) : s;
  cut = cut.replace(/,\s*$/, '');
  const open: string[] = [];
  inStr = false;
  esc = false;
  for (const c of cut) {
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') open.pop();
  }
  return cut + open.reverse().join('');
}

/**
 * Trouve et lit l'objet JSON dans la réponse : accepte les blocs ```json, le texte autour,
 * les virgules finales et les réponses tronquées. Renvoie null si rien n'est lisible.
 */
export function parseModelJson(raw: string): unknown | null {
  let s = raw.trim().replace(/^﻿/, '');
  const fence = s.match(/```(?:json|JSON)?\s*([\s\S]*?)(?:```|$)/);
  if (fence && fence[1].includes('{')) s = fence[1].trim();
  const start = s.indexOf('{');
  if (start < 0) return null;
  s = s.slice(start);
  const end = s.lastIndexOf('}');
  const candidates = [end >= 0 ? s.slice(0, end + 1) : s, s];
  for (const c of candidates) {
    for (const attempt of [c, c.replace(/,\s*([}\]])/g, '$1'), repairTruncated(c), repairTruncated(c).replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const v = JSON.parse(attempt);
        if (v && typeof v === 'object') return v;
      } catch {
        /* essai suivant */
      }
    }
  }
  return null;
}
