import { HttpError } from './http.js';

const BASE = 'https://api.mistral.ai/v1';

function apiKey(): string {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) {
    throw new HttpError(
      503,
      "La clé API Mistral n'est pas configurée sur le serveur (variable MISTRAL_API_KEY).",
    );
  }
  return key;
}

async function call(path: string, payload: unknown): Promise<any> {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => '');
    console.error('Mistral', r.status, detail.slice(0, 500));
    if (r.status === 401) throw new HttpError(502, 'La clé API Mistral est refusée par Mistral.');
    if (r.status === 429) throw new HttpError(429, 'Trop de requêtes vers Mistral, réessayez dans un instant.');
    throw new HttpError(502, `Mistral a renvoyé une erreur (${r.status}).`);
  }
  return r.json();
}

/** OCR d'un PDF scanné, d'une image ou d'un document bureautique, renvoyé en texte brut. */
export async function ocr(dataUrl: string): Promise<string> {
  const isImage = dataUrl.startsWith('data:image/');
  const document = isImage
    ? { type: 'image_url', image_url: dataUrl }
    : { type: 'document_url', document_url: dataUrl };
  const out = await call('/ocr', { model: 'mistral-ocr-latest', document });
  const pages: { markdown?: string }[] = out.pages ?? [];
  return pages.map((p) => p.markdown ?? '').join('\n\n');
}

/** Appel du modèle de langage en mode JSON. */
export async function chatJson(system: string, user: string): Promise<unknown> {
  const out = await call('/chat/completions', {
    model: process.env.MISTRAL_MODEL || 'mistral-large-latest',
    temperature: 0.3,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  const content: string = out.choices?.[0]?.message?.content ?? '';
  try {
    return JSON.parse(content);
  } catch {
    throw new HttpError(502, "La réponse de l'IA n'était pas lisible, réessayez.");
  }
}
