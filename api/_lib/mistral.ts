import { HttpError } from './http.js';
import { messageText, parseModelJson } from './json.js';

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

/** Appel du modèle de langage en mode JSON, avec un second essai si la réponse est illisible. */
export async function chatJson(system: string, user: string): Promise<unknown> {
  const model = process.env.MISTRAL_MODEL || 'mistral-large-latest';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const out = await call('/chat/completions', {
      model,
      temperature: attempt === 1 ? 0.3 : 0.1,
      max_tokens: 8000,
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
    });
    const choice = out.choices?.[0];
    const text = messageText(choice?.message?.content);
    const parsed = parseModelJson(text);
    if (parsed) return parsed;
    console.error(
      `Réponse illisible de ${model} (essai ${attempt}, fin : ${choice?.finish_reason}) :`,
      JSON.stringify(choice?.message?.content ?? out).slice(0, 2000),
    );
  }
  throw new HttpError(502, "La réponse de l'IA n'était pas lisible, réessayez.");
}
