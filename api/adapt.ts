import type { AdaptRequest } from '../shared/types.js';
import { guard, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { chatJson } from './_lib/mistral.js';
import { buildPrompt, normalize } from './_lib/prompts.js';

const KINDS = ['trous', 'dictee', 'qcm', 'gras'];

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const body = guard(req) as Partial<AdaptRequest>;
    if (!body.kind || !KINDS.includes(body.kind)) throw new HttpError(400, "Type d'adaptation inconnu.");
    if (typeof body.text !== 'string' || body.text.trim().length < 20) {
      throw new HttpError(400, 'Le document est vide ou trop court.');
    }
    const request: AdaptRequest = { kind: body.kind, text: body.text, options: body.options ?? {} };
    const { system, user } = buildPrompt(request);
    const raw = await chatJson(system, user);
    res.status(200).json(normalize(request.kind, raw));
  } catch (err) {
    sendError(res, err);
  }
}
