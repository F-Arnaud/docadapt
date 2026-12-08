import type { CSSProperties } from 'react';
import { blankWidth, type Layout, type Run, type Sheet } from '../lib/sheet';
import { tokenize } from '../lib/text';

interface Props {
  sheet: Sheet;
  layout: Layout;
  answers: boolean;
  /** Si fourni, les mots sont cliquables (ajout ou retrait d'un trou, du gras…). */
  onWord?: (word: string) => void;
}

export function layoutStyle(l: Layout): CSSProperties {
  return {
    fontFamily: `'${l.font}', Arial, sans-serif`,
    fontSize: `${l.size}pt`,
    lineHeight: l.lineHeight,
    letterSpacing: `${l.letterSpacing}em`,
    wordSpacing: `${l.wordSpacing}em`,
    ['--para-gap' as string]: `${l.paragraphSpacing}em`,
  };
}

function RunView({ r, answers, onWord }: { r: Run; answers: boolean; onWord?: (w: string) => void }) {
  const cls = [r.bold && 'b', (r.highlight || (answers && r.correct)) && 'hl'].filter(Boolean).join(' ') || undefined;
  const style = r.color ? { color: r.color } : undefined;
  if (r.blank) {
    const inner = answers ? (
      <span className="blank answer">{r.text}</span>
    ) : (
      <span className="blank" style={{ minWidth: `${blankWidth(r.text) * 0.55}em` }}>
        {r.hint ?? ''}
      </span>
    );
    return onWord ? (
      <button type="button" className="word-btn on" title="Retirer ce trou" onClick={() => onWord(r.text)}>
        {inner}
      </button>
    ) : (
      inner
    );
  }
  if (onWord && r.bold) {
    return (
      <button type="button" className={`word-btn on ${cls ?? ''}`} style={style} title="Retirer" onClick={() => onWord(r.text)}>
        {r.text}
      </button>
    );
  }
  if (onWord) {
    return (
      <span className={cls} style={style}>
        {tokenize(r.text).map((tk, i) =>
          tk.word ? (
            <button type="button" key={i} className="word-btn" onClick={() => onWord(tk.text)}>
              {tk.text}
            </button>
          ) : (
            tk.text
          ),
        )}
      </span>
    );
  }
  return (
    <span className={cls} style={style}>
      {r.text}
    </span>
  );
}

export function SheetView({ sheet, layout, answers, onWord }: Props) {
  const runs = (rs: Run[]) => rs.map((r, i) => <RunView key={i} r={r} answers={answers} onWord={onWord} />);
  return (
    <article className="sheet" style={layoutStyle(layout)} lang="fr">
      {answers && <p className="corrige-tag">Corrigé</p>}
      {sheet.blocks.map((b, i) => {
        switch (b.kind) {
          case 'title':
            return <h1 key={i}>{runs(b.runs)}</h1>;
          case 'heading':
            return <h2 key={i}>{runs(b.runs)}</h2>;
          case 'item':
            return (
              <p key={i} className="item">
                {runs(b.runs)}
              </p>
            );
          case 'choice':
            return (
              <p key={i} className="choice">
                <span className="checkbox" aria-hidden>
                  ☐
                </span>{' '}
                {runs(b.runs)}
              </p>
            );
          case 'answer-lines':
            return answers ? (
              <p key={i} className="answer-text">
                {b.runs.map((r) => r.text).join('')}
              </p>
            ) : (
              <div key={i} className="answer-lines" aria-hidden>
                <span />
                <span />
              </div>
            );
          case 'box':
            return (
              <p key={i} className="box">
                {runs(b.runs)}
              </p>
            );
          default:
            return b.runs.length ? (
              <p key={i}>{runs(b.runs)}</p>
            ) : (
              <p key={i} className="spacer" aria-hidden>
                &nbsp;
              </p>
            );
        }
      })}
    </article>
  );
}
