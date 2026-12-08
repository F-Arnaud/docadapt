import { useEffect, useMemo, useRef, useState } from 'react';
import type { DicteeResult, GrasResult, QcmResult, TrousResult } from '../../shared/types';
import { LayoutPanel } from '../components/LayoutPanel';
import { SheetView } from '../components/SheetView';
import { adapt } from '../lib/api';
import { download, exportDocx, safeName } from '../lib/exportDocx';
import type { Layout, Sheet } from '../lib/sheet';
import { breathGroups, speak, speechSupported } from '../lib/speech';
import { guessKeywords, norm, paragraphs, sentences } from '../lib/text';
import { buildDictee, buildGras, buildQcm, buildSpacing, buildTrous } from './builders';
import type { Adaptation } from './catalog';
import type { Doc } from '../components/DocInput';

interface Props {
  adaptation: Adaptation;
  doc: Doc;
  layout: Layout;
  onLayout: (l: Layout) => void;
}

/** Ajoute ou retire un mot d'une liste (comparaison sans casse ni accents). */
const toggle = (list: string[], word: string) =>
  list.some((w) => norm(w) === norm(word)) ? list.filter((w) => norm(w) !== norm(word)) : [...list, word];

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="field inline">
      <span>{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))} />
    </label>
  );
}

const NIVEAUX = ['CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e', 'Lycée'];

function Niveau({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field inline">
      <span>Niveau</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {NIVEAUX.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
}

export function Workspace({ adaptation, doc, layout, onLayout }: Props) {
  const id = adaptation.id;
  const title = doc.title.trim() || 'Document adapté';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState(false);
  const [niveau, setNiveau] = useState(() => localStorage.getItem('docadapt.niveau') ?? '6e');
  useEffect(() => { localStorage.setItem('docadapt.niveau', niveau); }, [niveau]);

  // Texte à trous
  const [nbMots, setNbMots] = useState(12);
  const [keywords, setKeywords] = useState<string[] | null>(null);
  const [trousOpt, setTrousOpt] = useState({ firstOnly: false, wordBank: true, firstLetter: false });
  // Dictée
  const [dictOpt, setDictOpt] = useState({ longueur: 'courte' as 'courte' | 'moyenne' | 'longue', nbTrous: 8, focus: '' });
  const [dictee, setDictee] = useState<DicteeResult | null>(null);
  const [dictSheetOpt, setDictSheetOpt] = useState({ wordBank: false, firstLetter: false });
  // QCM
  const [qcmOpt, setQcmOpt] = useState({ nbQcm: 5, nbQuestions: 3, includeText: true });
  const [qcm, setQcm] = useState<QcmResult | null>(null);
  // Gras
  const [gras, setGras] = useState<GrasResult | null>(null);
  // Aération
  const [spaceOpt, setSpaceOpt] = useState({ sentencePerLine: true, alternateColors: false, numberSentences: false });

  async function run<T>(fn: () => Promise<T>, apply: (r: T) => void) {
    setBusy(true);
    setError('');
    try {
      apply(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const generate = () => {
    if (id === 'trous') return run(() => adapt<TrousResult>({ kind: 'trous', text: doc.text, options: { nbMots } }), (r) => setKeywords(r.mots_cles));
    if (id === 'dictee')
      return run(() => adapt<DicteeResult>({ kind: 'dictee', text: doc.text, options: { niveau, ...dictOpt } }), (r) => {
        setDictee(r);
        setAnswers(false);
      });
    if (id === 'qcm') return run(() => adapt<QcmResult>({ kind: 'qcm', text: doc.text, options: { niveau, ...qcmOpt } }), setQcm);
    if (id === 'gras') return run(() => adapt<GrasResult>({ kind: 'gras', text: doc.text, options: { nbMots: 15 } }), setGras);
  };

  // Lance automatiquement l'IA à l'ouverture (sauf pour la dictée, qui a des réglages à choisir avant).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (id === 'trous' || id === 'qcm' || id === 'gras') generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sheet: Sheet | null = useMemo(() => {
    switch (id) {
      case 'trous':
        return keywords ? buildTrous(title, doc.text, keywords, trousOpt) : null;
      case 'dictee':
        return dictee ? buildDictee(dictee, dictSheetOpt) : null;
      case 'qcm':
        return qcm ? buildQcm(title, doc.text, qcm, qcmOpt) : null;
      case 'gras':
        return gras ? buildGras(title, doc.text, { bold: gras.mots_importants, definitions: gras.definitions }) : null;
      case 'aeration':
        return buildSpacing(title, doc.text, spaceOpt);
    }
  }, [id, title, doc.text, keywords, trousOpt, dictee, dictSheetOpt, qcm, qcmOpt, gras, spaceOpt]);

  const onWord =
    id === 'trous' && keywords
      ? (w: string) => setKeywords(toggle(keywords, w))
      : id === 'gras' && gras
        ? (w: string) => setGras({ ...gras, mots_importants: toggle(gras.mots_importants, w) })
        : undefined;

  const showAnswers = adaptation.hasAnswers && answers;

  async function exportWord() {
    if (!sheet) return;
    const blob = await exportDocx(sheet, layout, showAnswers);
    download(blob, `${safeName(sheet.title)}${showAnswers ? '_corrige' : ''}.docx`);
  }

  return (
    <div className="workspace">
      <aside className="options">
        {id === 'trous' && (
          <div className="panel">
            <h3>Réglages du texte à trous</h3>
            <Num label="Nombre de mots-clés" value={nbMots} min={3} max={40} onChange={setNbMots} />
            <div className="row wrap">
              <button type="button" className="primary" disabled={busy} onClick={generate}>
                {keywords ? '🔄 Rechoisir avec l’IA' : '✨ Choisir les mots-clés'}
              </button>
              <button type="button" disabled={busy} onClick={() => setKeywords(guessKeywords(doc.text, nbMots))} title="Choix automatique simple, sans IA">
                Sans IA
              </button>
            </div>
            <Check label="Boîte à mots" checked={trousOpt.wordBank} onChange={(wordBank) => setTrousOpt({ ...trousOpt, wordBank })} />
            <Check label="Donner la première lettre" checked={trousOpt.firstLetter} onChange={(firstLetter) => setTrousOpt({ ...trousOpt, firstLetter })} />
            <Check label="Un seul trou par mot (1re fois)" checked={trousOpt.firstOnly} onChange={(firstOnly) => setTrousOpt({ ...trousOpt, firstOnly })} />
            {keywords && <p className="hint">Touchez un mot du texte pour en faire un trou, ou un trou pour le retirer.</p>}
          </div>
        )}

        {id === 'dictee' && (
          <div className="panel">
            <h3>Réglages de la dictée</h3>
            <Niveau value={niveau} onChange={setNiveau} />
            <label className="field inline">
              <span>Longueur</span>
              <select value={dictOpt.longueur} onChange={(e) => setDictOpt({ ...dictOpt, longueur: e.target.value as typeof dictOpt.longueur })}>
                <option value="courte">Courte (40-60 mots)</option>
                <option value="moyenne">Moyenne (70-100 mots)</option>
                <option value="longue">Longue (110-150 mots)</option>
              </select>
            </label>
            <Num label="Nombre de trous" value={dictOpt.nbTrous} min={3} max={25} onChange={(nbTrous) => setDictOpt({ ...dictOpt, nbTrous })} />
            <label className="field">
              <span>Points à travailler (facultatif)</span>
              <input type="text" value={dictOpt.focus} placeholder="Ex. : accords dans le groupe nominal, a/à" onChange={(e) => setDictOpt({ ...dictOpt, focus: e.target.value })} />
            </label>
            <button type="button" className="primary" disabled={busy} onClick={generate}>
              {dictee ? '🔄 Nouvelle dictée' : '✨ Générer la dictée'}
            </button>
            {dictee && (
              <>
                <Check label="Boîte à mots" checked={dictSheetOpt.wordBank} onChange={(wordBank) => setDictSheetOpt({ ...dictSheetOpt, wordBank })} />
                <Check label="Donner la première lettre" checked={dictSheetOpt.firstLetter} onChange={(firstLetter) => setDictSheetOpt({ ...dictSheetOpt, firstLetter })} />
              </>
            )}
            {dictee && <DicteePlayer text={dictee.texte} />}
          </div>
        )}

        {id === 'qcm' && (
          <div className="panel">
            <h3>Réglages des questions</h3>
            <Niveau value={niveau} onChange={setNiveau} />
            <Num label="Questions à choix multiple" value={qcmOpt.nbQcm} min={0} max={15} onChange={(nbQcm) => setQcmOpt({ ...qcmOpt, nbQcm })} />
            <Num label="Questions ouvertes" value={qcmOpt.nbQuestions} min={0} max={10} onChange={(nbQuestions) => setQcmOpt({ ...qcmOpt, nbQuestions })} />
            <Check label="Mettre le texte avant les questions" checked={qcmOpt.includeText} onChange={(includeText) => setQcmOpt({ ...qcmOpt, includeText })} />
            <button type="button" className="primary" disabled={busy} onClick={generate}>
              {qcm ? '🔄 Nouvelles questions' : '✨ Générer les questions'}
            </button>
          </div>
        )}

        {id === 'gras' && (
          <div className="panel">
            <h3>Mots importants et définitions</h3>
            <button type="button" className="primary" disabled={busy} onClick={generate}>
              {gras ? '🔄 Refaire avec l’IA' : '✨ Repérer avec l’IA'}
            </button>
            {gras && (
              <p className="hint">
                {gras.mots_importants.length} mots en gras, {gras.definitions.length} définitions surlignées. Touchez un mot pour le mettre en gras ou l’enlever.
              </p>
            )}
          </div>
        )}

        {id === 'aeration' && (
          <div className="panel">
            <h3>Aérer le texte</h3>
            <Check label="Une phrase par ligne" checked={spaceOpt.sentencePerLine} onChange={(sentencePerLine) => setSpaceOpt({ ...spaceOpt, sentencePerLine })} />
            <Check label="Numéroter les phrases" checked={spaceOpt.numberSentences} onChange={(numberSentences) => setSpaceOpt({ ...spaceOpt, numberSentences })} />
            <Check label="Alterner deux couleurs" checked={spaceOpt.alternateColors} onChange={(alternateColors) => setSpaceOpt({ ...spaceOpt, alternateColors })} />
            {speechSupported() && <DicteePlayer text={doc.text} label="Écouter le texte" breath={false} />}
          </div>
        )}

        <LayoutPanel layout={layout} onChange={onLayout} open={id === 'aeration'} />
      </aside>

      <section className="result">
        <div className="toolbar">
          {adaptation.hasAnswers && (
            <div className="segmented" role="group" aria-label="Version">
              <button type="button" aria-pressed={!answers} onClick={() => setAnswers(false)}>
                Version élève
              </button>
              <button type="button" aria-pressed={answers} onClick={() => setAnswers(true)}>
                Corrigé
              </button>
            </div>
          )}
          <span className="grow" />
          <button type="button" disabled={!sheet} onClick={() => window.print()}>
            🖨️ Imprimer / PDF
          </button>
          <button type="button" disabled={!sheet} onClick={exportWord}>
            📝 Word
          </button>
        </div>
        {busy && (
          <p className="status busy" role="status">
            L’IA prépare l’adaptation…
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
            {id === 'trous' && ' Vous pouvez utiliser le bouton « Sans IA ».'}
          </p>
        )}
        {sheet ? (
          <div className="sheet-wrap">
            <SheetView sheet={sheet} layout={layout} answers={showAnswers} onWord={showAnswers ? undefined : onWord} />
          </div>
        ) : (
          !busy && !error && <p className="placeholder">{id === 'dictee' ? 'Choisissez les réglages puis « Générer la dictée ».' : 'Le résultat apparaîtra ici.'}</p>
        )}
      </section>
    </div>
  );
}

/** Lecteur de dictée : tout le texte, ou phrase par phrase en groupes de souffle, avec vitesse réglable. */
function DicteePlayer({ text, label = 'Lire la dictée', breath = true }: { text: string; label?: string; breath?: boolean }) {
  const all = useMemo(() => paragraphs(text).flatMap(sentences), [text]);
  const [rate, setRate] = useState(0.8);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);
  if (!speechSupported()) return <p className="hint">La lecture à voix haute n’est pas disponible sur ce navigateur.</p>;

  const play = (parts: string[], from?: number) => {
    stopRef.current?.();
    setPlaying(true);
    stopRef.current = speak(parts, rate, from === undefined ? undefined : () => setIdx(from), () => setPlaying(false));
  };
  const sentence = (i: number) => {
    const k = Math.max(0, Math.min(all.length - 1, i));
    setIdx(k);
    play(breath ? breathGroups(all[k]) : [all[k]], k);
  };

  return (
    <div className="player">
      <h4>🔊 {label}</h4>
      <label className="field">
        <span>Vitesse : {Math.round(rate * 100)} %</span>
        <input type="range" min={0.5} max={1.2} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
      </label>
      <div className="row wrap">
        <button type="button" onClick={() => play(all)}>
          ▶ Tout lire
        </button>
        <button type="button" disabled={!playing} onClick={() => stopRef.current?.()}>
          ■ Stop
        </button>
      </div>
      <div className="row wrap">
        <button type="button" onClick={() => sentence(idx - 1)} aria-label="Phrase précédente">
          ⏮
        </button>
        <button type="button" onClick={() => sentence(idx)}>
          Phrase {idx + 1}/{all.length}
        </button>
        <button type="button" onClick={() => sentence(idx + 1)} aria-label="Phrase suivante">
          ⏭
        </button>
      </div>
    </div>
  );
}
