import { guard, header, HttpError, sendError, type ApiRequest, type ApiResponse } from './_lib/http.js';
import { ocr } from './_lib/mistral.js';
import { ENTETE_PAGES, lirePages, PAGES_PAR_TRANCHE, tranches } from '../shared/pages.js';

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
    // Un crédit par tranche de 10 pages : l'IA ne lit que les pages payées, même si le nombre annoncé est faux.
    const pages = lirePages(header(req, ENTETE_PAGES));
    const pdf = dataUrl.startsWith('data:application/pdf') || dataUrl.slice(0, 200).includes(',JVBERi');
    if (pdf && !pages) throw new HttpError(400, 'Rechargez la page, puis ajoutez de nouveau votre PDF.');
    const text = await ocr(dataUrl, tranches(pages) * PAGES_PAR_TRANCHE);
    res.status(200).json({ text });
  } catch (err) {
    sendError(res, err);
  }
}
