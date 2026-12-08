import type { GrammairePhrase } from '../shared/types.js';
import { MAX_MOTS, GRAMMAIRE_MODEL, GRAMMAIRE_SYSTEM, buildGrammairePrompt, normalizeGrammaire } from './_lib/grammaire.js';
import { guard, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { chatJson } from './_lib/mistral.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const body = guard(req);
    const raw = body.phrases;
    if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, 'Aucune phrase à analyser.');
    const phrases: GrammairePhrase[] = raw
      .filter(Array.isArray)
      .map((p: any[]) =>
        p
          .filter((m) => typeof m?.i === 'number' && typeof m?.w === 'string' && m.w.length <= 40)
          .map((m) => ({ i: m.i, w: m.w })),
      )
      .filter((p) => p.length);
    const count = phrases.reduce((n, p) => n + p.length, 0);
    if (!count) throw new HttpError(400, 'Aucune phrase à analyser.');
    if (count > MAX_MOTS) throw new HttpError(413, 'Trop de mots à analyser en une fois.');
    const valid = new Set(phrases.flat().map((m) => m.i));
    const textes = Array.isArray(body.textes) ? body.textes.map((t) => (typeof t === 'string' ? t.slice(0, 600) : '')) : [];
    const result = await chatJson(GRAMMAIRE_SYSTEM, buildGrammairePrompt(phrases, textes), {
      model: GRAMMAIRE_MODEL(),
      maxTokens: count * 25 + 200,
      attempts: 1,
    });
    res.status(200).json({ mots: normalizeGrammaire(result, valid) });
  } catch (err) {
    sendError(res, err);
  }
}
