import type { AdaptRequest, QcmResult } from '../shared/types.js';
import { guard, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { chatJson } from './_lib/mistral.js';
import { buildPrompt, normalize } from './_lib/prompts.js';

const KINDS = ['trous', 'qcm'];
/** Modèle rapide pour les adaptations (le modèle « large » dépassait le temps limite). */
const QCM_MODEL = () => process.env.MISTRAL_QCM_MODEL || 'mistral-medium-latest';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const body = guard(req) as Partial<AdaptRequest>;
    if (!body.kind || !KINDS.includes(body.kind)) throw new HttpError(400, "Type d'adaptation inconnu.");
    if (typeof body.text !== 'string' || body.text.trim().length < 20) {
      throw new HttpError(400, 'Le document est vide ou trop court.');
    }
    const request: AdaptRequest = { kind: body.kind, text: body.text, options: body.options ?? {} };
    if (request.kind === 'qcm') {
      // QCM et questions ouvertes sont préparés en parallèle : deux réponses courtes
      // arrivent bien plus vite qu'une seule longue.
      const o = request.options ?? {};
      const parts = [
        { ...request, options: { ...o, nbQuestions: 0 } },
        { ...request, options: { ...o, nbQcm: 0 } },
      ].filter((r) => (r.options.nbQuestions ?? 3) > 0 || (r.options.nbQcm ?? 5) > 0);
      const results = await Promise.all(
        parts.map((r) => {
          const { system, user } = buildPrompt(r);
          return chatJson(system, user, { model: QCM_MODEL(), maxTokens: 3000 });
        }),
      );
      const merged = results.map((raw) => normalize('qcm', raw) as QcmResult);
      res.status(200).json({
        qcm: merged.flatMap((m) => m.qcm),
        questions: merged.flatMap((m) => m.questions),
      } satisfies QcmResult);
      return;
    }
    const { system, user } = buildPrompt(request);
    const raw = await chatJson(system, user, { model: QCM_MODEL(), maxTokens: 1500 });
    res.status(200).json(normalize(request.kind, raw));
  } catch (err) {
    sendError(res, err);
  }
}
