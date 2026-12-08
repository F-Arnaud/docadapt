import type { CSSProperties, ReactNode } from 'react';
import { blankWidth, type Layout, type Run, type Sheet } from '../lib/sheet';
import { labelText, natureColor, type GrammarView } from '../lib/grammar';
import { tokenize } from '../lib/text';

interface Props {
  sheet: Sheet;
  layout: Layout;
  answers: boolean;
  /** Si fourni, les mots sont cliquables (ajout ou retrait d'un trou, du gras…). */
  onWord?: (word: string) => void;
  /** Option Grammaire : étiquettes de nature et de fonction sous les mots. */
  grammar?: GrammarView;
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

/** Mot avec son étiquette grammaticale dessous (ou cliquable pour l'afficher). */
function GramWord({ r, g, children }: { r: Run; g: GrammarView; children: ReactNode }) {
  const label = g.labels[r.gi!];
  const shown = !!label && (g.mode === 'tous' || g.revealed.has(r.gi!));
  const lines = label && shown ? labelText(label, g.nature, g.fonction) : [];
  const title = label ? [label.nature, label.fonction, label.detail].filter(Boolean).join(' · ') : undefined;
  const content = (
    <>
      <span className="gw-word">{children}</span>
      {lines.length > 0 && (
        <span className="gw-label" style={{ color: natureColor(label!.nature) }}>
          {lines.map((l, k) => (
            <span key={k}>{l}</span>
          ))}
        </span>
      )}
    </>
  );
  if (g.mode === 'clic' && label) {
    return (
      <button type="button" className={`gw word-btn ${shown ? 'on' : ''}`} title={title} onClick={() => g.onToggle(r.gi!)}>
        {content}
      </button>
    );
  }
  return (
    <span className="gw" title={title}>
      {content}
    </span>
  );
}

function RunView({ r, answers, onWord, grammar }: { r: Run; answers: boolean; onWord?: (w: string) => void; grammar?: GrammarView }) {
  if (grammar && r.gi !== undefined) {
    return (
      <GramWord r={r} g={grammar}>
        <RunView r={r.blank ? r : { ...r, gi: undefined }} answers={answers} onWord={grammar.mode === 'clic' ? undefined : onWord} grammar={r.blank ? undefined : grammar} />
      </GramWord>
    );
  }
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

export function SheetView({ sheet, layout, answers, onWord, grammar }: Props) {
  // Seuls les blocs qui reprennent le texte du document sont cliquables (pas les consignes ni la boîte à mots).
  const runs = (rs: Run[], doc?: boolean) =>
    rs.map((r, i) => <RunView key={i} r={r} answers={answers} onWord={doc ? onWord : undefined} grammar={grammar} />);
  return (
    <article className={`sheet${grammar ? ' with-grammar' : ''}`} style={layoutStyle(layout)} lang="fr">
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
              <p key={i}>{runs(b.runs, b.doc)}</p>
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
