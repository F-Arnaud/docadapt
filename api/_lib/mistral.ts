import { HttpError } from './http.js';
import { messageText, parseModelJson } from './json.js';
import { compterMistral } from './compteur-budget.js';

const BASE = 'https://api.mistral.ai/v1';

class TimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'TimeoutError';
  }
}

const LENT = 'TextEduc met trop de temps à répondre. Réessayez, ou essayez avec un texte plus court.';

function apiKey(): string {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) {
    throw new HttpError(
      503,
      "TextEduc n'est pas encore configuré sur le serveur.",
    );
  }
  return key;
}

async function call(path: string, payload: unknown, timeoutMs = 0): Promise<any> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
      body: JSON.stringify(payload),
      signal: timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new TimeoutError();
    }
    throw err;
  }
  if (!r.ok) {
    const detail = await r.text().catch(() => '');
    console.error('Mistral', r.status, detail.slice(0, 500));
    if (r.status === 401) throw new HttpError(502, "TextEduc est momentanément indisponible.");
    if (r.status === 429) throw new HttpError(429, 'Trop de demandes en ce moment, réessayez dans un instant.');
    throw new HttpError(502, `TextEduc a rencontré une erreur (${r.status}), réessayez.`);
  }
  const out = await r.json();
  // Tableau de bord Budget de numeduc.fr : jetons et pages consommés (sans effet hors Cloudflare).
  await compterMistral(path, payload, out);
  return out;
}

/** OCR d'un PDF scanné, d'une image ou d'un document bureautique, renvoyé en texte brut ; les pages après maxPages ne sont pas lues. */
export async function ocr(dataUrl: string, maxPages: number): Promise<string> {
  const isImage = dataUrl.startsWith('data:image/');
  const document = isImage
    ? { type: 'image_url', image_url: dataUrl }
    : { type: 'document_url', document_url: dataUrl };
  const out = await call('/ocr', { model: 'mistral-ocr-latest', document, pages: `0-${maxPages - 1}` });
  const pages: { markdown?: string }[] = out.pages ?? [];
  return pages.map((p) => p.markdown ?? '').join('\n\n');
}

/** Appel du modèle de langage en mode JSON, avec un second essai si la réponse est illisible. */
export interface ChatOptions {
  model?: string;
  maxTokens?: number;
  attempts?: number;
  /** Temps total accordé (essais compris), en millisecondes. */
  budgetMs?: number;
}

export async function chatJson(system: string, user: string, opts: ChatOptions = {}): Promise<unknown> {
  const model = opts.model || process.env.MISTRAL_MODEL || 'mistral-large-latest';
  const attempts = opts.attempts ?? 2;
  const deadline = Date.now() + (opts.budgetMs ?? 240_000);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const left = deadline - Date.now();
    // Un second essai n'a de sens que s'il reste assez de temps pour aboutir.
    if (attempt > 1 && left < 20_000) break;
    let out: any;
    try {
      out = await call('/chat/completions', {
      model,
      temperature: attempt === 1 ? 0.3 : 0.1,
      max_tokens: opts.maxTokens ?? 8000,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        {
          role: 'user',
          content:
            attempt === 1
              ? user
              : `${user}\n\nIMPORTANT : réponds uniquement avec l'objet JSON, sans bloc de code, sans commentaire, et en restant bref pour ne pas être coupé.`,
        },
      ],
      }, left);
    } catch (err) {
      if (err instanceof TimeoutError) throw new HttpError(504, LENT);
      throw err;
    }
    const choice = out.choices?.[0];
    const text = messageText(choice?.message?.content);
    const parsed = parseModelJson(text);
    if (parsed) return parsed;
    console.error(
      `Réponse illisible de ${model} (essai ${attempt}, fin : ${choice?.finish_reason}) :`,
      JSON.stringify(choice?.message?.content ?? out).slice(0, 2000),
    );
  }
  throw new HttpError(502, "TextEduc n'a pas pu préparer l'adaptation, réessayez.");
}
