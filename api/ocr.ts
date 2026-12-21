import { guard, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { ocr } from './_lib/mistral.js';

// Les photos sont réduites dans le navigateur ; un PDF scanné peut rester lourd.
// Le base64 ajoute environ 33 % : 14 Mo de texte ≈ 10 Mo de fichier.
const MAX_DATA_URL = 14_000_000;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const body = guard(req);
    const dataUrl = body.dataUrl;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) throw new HttpError(400, 'Fichier manquant.');
    if (dataUrl.length > MAX_DATA_URL) {
      throw new HttpError(413, 'Fichier trop lourd pour la reconnaissance de texte (10 Mo maximum).');
    }
    const text = await ocr(dataUrl);
    res.status(200).json({ text });
  } catch (err) {
    sendError(res, err);
  }
}
