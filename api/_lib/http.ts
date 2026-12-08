// Types minimaux compatibles avec les fonctions Node de Vercel et avec le serveur de dev Vite.
export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function header(req: ApiRequest, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

/** Vérifie la méthode, le code d'accès facultatif, et renvoie le corps JSON. */
export function guard(req: ApiRequest): Record<string, unknown> {
  if (req.method !== 'POST') throw new HttpError(405, 'Méthode non autorisée.');
  const expected = process.env.APP_ACCESS_CODE;
  if (expected && header(req, 'x-access-code') !== expected) {
    throw new HttpError(401, "Code d'accès manquant ou incorrect. Renseignez-le dans les réglages de l'application.");
  }
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      throw new HttpError(400, 'Requête invalide.');
    }
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Requête invalide.');
  return body as Record<string, unknown>;
}

export function sendError(res: ApiResponse, err: unknown): void {
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Erreur inconnue.';
  if (status === 500) console.error(err);
  res.status(status).json({ error: message });
}
