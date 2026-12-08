import { guard, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { ocr } from './_lib/mistral.js';

// Vercel limite le corps d'une requête à 4,5 Mo ; le base64 ajoute environ 33 %.
const MAX_DATA_URL = 4_400_000;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const body = guard(req);
    const dataUrl = body.dataUrl;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) throw new HttpError(400, 'Fichier manquant.');
    if (dataUrl.length > MAX_DATA_URL) {
      throw new HttpError(413, 'Fichier trop lourd pour la reconnaissance de texte (3 Mo maximum).');
    }
    const text = await ocr(dataUrl);
    res.status(200).json({ text });
  } catch (err) {
    sendError(res, err);
  }
}
