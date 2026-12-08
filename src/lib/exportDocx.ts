import { gramCells, hasVisibleLabel, packLines, PAGE_WIDTH, textTwips, type GrammarView } from './grammar';
import { blankWidth, type Block, type Layout, type Run, type Sheet } from './sheet';

const twips = (pt: number) => Math.round(pt * 20);

export async function exportDocx(sheet: Sheet, layout: Layout, answers: boolean, grammar?: GrammarView): Promise<Blob> {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle } = d;
  // Lexend et OpenDyslexic doivent être installées sur l'ordinateur pour s'afficher dans Word.
  const base = { font: layout.font, size: Math.round(layout.size * 2), characterSpacing: twips(layout.letterSpacing * layout.size) };

  const runOf = (r: Run, extra: Record<string, unknown> = {}) => {
    if (r.blank) {
      if (answers) return [new TextRun({ ...base, ...extra, text: r.text, bold: true, underline: {}, color: '1F6F3A' })];
      const line = '_'.repeat(blankWidth(r.text));
      return [new TextRun({ ...base, ...extra, text: r.hint ? `${r.hint}${line}` : line })];
    }
    return [
      new TextRun({
        ...base,
        ...extra,
        text: r.text,
        bold: r.bold,
        color: r.color?.replace('#', ''),
        highlight: r.highlight || (answers && r.correct) ? 'yellow' : undefined,
      }),
    ];
  };

  const spacing = { line: Math.round(layout.lineHeight * 240), after: twips(layout.paragraphSpacing * layout.size) };
  const para = (b: Block) => {
    switch (b.kind) {
      case 'title':
        return [new Paragraph({ alignment: AlignmentType.CENTER, spacing, children: b.runs.flatMap((r) => runOf(r, { bold: true, size: Math.round(layout.size * 2.6) })) })];
      case 'heading':
        return [new Paragraph({ spacing: { ...spacing, before: twips(layout.size) }, children: b.runs.flatMap((r) => runOf(r, { bold: true, size: Math.round(layout.size * 2.3), color: '2F5D8A' })) })];
      case 'choice':
        return [new Paragraph({ spacing, indent: { left: 567 }, children: [new TextRun({ ...base, text: '☐  ' }), ...b.runs.flatMap((r) => runOf(r))] })];
      case 'answer-lines':
        if (answers) return [new Paragraph({ spacing, indent: { left: 567 }, children: b.runs.flatMap((r) => runOf(r, { italics: true, color: '1F6F3A' })) })];
        return [1, 2].map(() => new Paragraph({ spacing, indent: { left: 567 }, children: [new TextRun({ ...base, text: '_'.repeat(60) })] }));
      case 'box': {
        const border = { style: BorderStyle.SINGLE, size: 8, color: '2F5D8A', space: 6 };
        return [new Paragraph({ spacing, border: { top: border, bottom: border, left: border, right: border }, children: b.runs.flatMap((r) => runOf(r)) })];
      }
      default:
        if (b.doc && grammar && hasVisibleLabel(b, grammar)) return gramTables(b);
        return [new Paragraph({ spacing, children: b.runs.flatMap((r) => runOf(r)) })];
    }
  };

  // Option Grammaire : chaque ligne du paragraphe devient un tableau sans bordure,
  // une colonne par mot, l'étiquette centrée sous le mot. Word, LibreOffice et Google Docs
  // affichent tous correctement ce format (contrairement aux indices ou au texte « ruby »).
  const labelSize = Math.max(19, Math.round(layout.size * 1.45)); // demi-points : 10 pt pour un texte en 14 pt
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
  const gramTables = (b: Block) => {
    const cells = gramCells(b.runs, grammar!);
    const lines = packLines(cells, {
      lineWidth: PAGE_WIDTH,
      textWidth: (text) => textTwips(text, layout.size, layout.letterSpacing),
      labelWidth: (text) => textTwips(text, labelSize / 2, 0, true),
    });
    // Un petit paragraphe vide sépare deux lignes : sans lui, Word et LibreOffice fusionnent les tableaux voisins.
    const sep = () => new Paragraph({ spacing: { before: 0, after: 0, line: 120 }, children: [new TextRun({ text: '', size: 4 })] });
    const out: (InstanceType<typeof Paragraph> | InstanceType<typeof d.Table>)[] = lines.flatMap((line, k) => [
      ...(k > 0 ? [sep()] : []),
        new d.Table({
          layout: d.TableLayoutType.FIXED,
          width: { size: line.reduce((n, c) => n + c.width, 0), type: d.WidthType.DXA },
          borders: noBorders,
          columnWidths: line.map((c) => c.width),
          rows: [
            new d.TableRow({
              cantSplit: true,
              children: line.map(
                (c) =>
                  new d.TableCell({
                    width: { size: c.width, type: d.WidthType.DXA },
                    borders: { top: none, bottom: none, left: none, right: none },
                    margins: { top: 0, bottom: 0, left: 0, right: 0 },
                    children: [
                      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 276, after: 0 }, children: c.runs.flatMap((r) => runOf(r)) }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { line: 220, after: 60 },
                        children: c.label.map(
                          (l, k) => new TextRun({ font: 'Arial', size: labelSize, bold: true, color: c.color.slice(1), text: l, break: k > 0 ? 1 : 0 }),
                        ),
                      }),
                    ],
                  }),
              ),
            }),
          ],
        }),
    ]);
    // Espace entre deux paragraphes.
    out.push(new Paragraph({ spacing: { after: twips(layout.paragraphSpacing * layout.size) }, children: [] }));
    return out;
  };

  const doc = new Document({
    creator: 'NumAdapt',
    title: sheet.title,
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children: sheet.blocks.flatMap(para) }],
  });
  return Packer.toBlob(doc);
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const safeName = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'document';
