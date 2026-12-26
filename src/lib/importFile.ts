import { ocr } from './api';

export interface Imported {
  name: string;
  text: string;
  via: 'texte' | 'word' | 'pdf' | 'ocr';
}

const readDataUrl = (f: File) =>
  new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(new Error('Lecture du fichier impossible.'));
    r.readAsDataURL(f);
  });

/**
 * Photo du téléphone : souvent 4 à 12 Mo. On la réduit (côté le plus long 2400 px, JPEG)
 * avant la reconnaissance du texte, ce qui suffit pour une page et passe sous la limite d'envoi.
 */
export async function imageDataUrl(file: File, maxSide = 2400, quality = 0.85): Promise<string> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      if (scale === 1 && file.size < 1_500_000 && /jpe?g|png|webp/.test(file.type)) return await readDataUrl(file);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Image que le navigateur ne sait pas ouvrir : on l'envoie telle quelle.
    return readDataUrl(file);
  }
}

async function ouvrirPdf(buf: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  return pdfjs.getDocument({ data: buf }).promise;
}

/** Nombre de pages d'un PDF, qui fixe son prix. */
export async function pagesPdf(file: File): Promise<number> {
  try {
    const doc = await ouvrirPdf(await file.arrayBuffer());
    const n = doc.numPages;
    await doc.loadingTask.destroy();
    return n;
  } catch {
    throw new Error(`« ${file.name} » ne s’ouvre pas : ce PDF est protégé par un mot de passe ou abîmé.`);
  }
}

async function pdfText(buf: ArrayBuffer): Promise<string> {
  const doc = await ouvrirPdf(buf);
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    let lastY: number | null = null;
    for (const it of content.items as { str?: string; transform?: number[]; hasEOL?: boolean }[]) {
      if (typeof it.str !== 'string') continue;
      const y = it.transform?.[5] ?? null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && line) {
        lines.push(line);
        line = '';
      }
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      }
      lastY = y;
    }
    if (line) lines.push(line);
    pages.push(joinLines(lines));
  }
  return pages.join('\n\n');
}

/** Recolle les lignes d'un même paragraphe coupées par la mise en page du PDF. */
export function joinLines(lines: string[]): string {
  let out = '';
  for (const raw of lines) {
    const l = raw.replace(/\s+/g, ' ').trim();
    if (!l) {
      out += '\n';
      continue;
    }
    if (!out || out.endsWith('\n')) out += l;
    else if (/[.!?:»]$/.test(out)) out += '\n' + l;
    else if (out.endsWith('-')) out = out.slice(0, -1) + l;
    else out += ' ' + l;
  }
  return out;
}

/** pages : nombre de pages d'un PDF (pagesPdf). */
export async function importFile(file: File, onStatus: (s: string) => void, pages?: number): Promise<Imported> {
  const name = file.name;
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'txt' || ext === 'md' || file.type === 'text/plain') {
    return { name, text: await file.text(), via: 'texte' };
  }
  if (ext === 'docx') {
    onStatus('Lecture du document Word…');
    const mammoth = await import('mammoth');
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { name, text: value, via: 'word' };
  }
  if (ext === 'pdf') {
    onStatus('Lecture du PDF…');
    const text = await pdfText(await file.arrayBuffer()).catch(() => '');
    if (text.replace(/\s/g, '').length > 50) return { name, text, via: 'pdf' };
    onStatus('PDF scanné : reconnaissance du texte (OCR)…');
    return { name, text: (await ocr(await readDataUrl(file), pages)).text, via: 'ocr' };
  }
  if (file.type.startsWith('image/')) {
    onStatus('Préparation de la photo…');
    const dataUrl = await imageDataUrl(file);
    onStatus("Reconnaissance du texte de l'image (OCR)…");
    return { name, text: (await ocr(dataUrl)).text, via: 'ocr' };
  }
  if (ext === 'doc' || ext === 'odt' || ext === 'rtf') {
    onStatus('Conversion du document…');
    try {
      return { name, text: (await ocr(await readDataUrl(file))).text, via: 'ocr' };
    } catch (e) {
      if (e instanceof Error && e.message.includes('/mon-compte')) throw e; // plus assez de crédits
      throw new Error(
        `Ce format (.${ext}) n'a pas pu être lu. Ouvrez-le dans Word ou LibreOffice et enregistrez-le en .docx ou en PDF.`,
      );
    }
  }
  throw new Error('Format non pris en charge. Utilisez un fichier .txt, .docx, .pdf ou une photo.');
}

/** Nettoie le Markdown renvoyé par l'OCR pour garder du texte simple. */
export function cleanText(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$)/g, '$1$2')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
