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

export function header(req: ApiRequest, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

/** N'accepte que les requêtes envoyées par l'app elle-même (même adresse), pas par un autre site. */
function sameOrigin(req: ApiRequest): boolean {
  const origin = header(req, 'origin');
  const host = header(req, 'x-forwarded-host') ?? header(req, 'host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Vérifie la méthode et la provenance, et renvoie le corps JSON. */
export function guard(req: ApiRequest): Record<string, unknown> {
  if (req.method !== 'POST') throw new HttpError(405, 'Méthode non autorisée.');
  if (!sameOrigin(req)) throw new HttpError(403, 'Requête refusée.');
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
