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

async function pdfText(buf: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: buf }).promise;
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

export async function importFile(file: File, onStatus: (s: string) => void): Promise<Imported> {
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
    return { name, text: (await ocr(await readDataUrl(file))).text, via: 'ocr' };
  }
  if (file.type.startsWith('image/')) {
    onStatus("Reconnaissance du texte de l'image (OCR)…");
    return { name, text: (await ocr(await readDataUrl(file))).text, via: 'ocr' };
  }
  if (ext === 'doc' || ext === 'odt' || ext === 'rtf') {
    onStatus('Conversion du document…');
    try {
      return { name, text: (await ocr(await readDataUrl(file))).text, via: 'ocr' };
    } catch {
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
