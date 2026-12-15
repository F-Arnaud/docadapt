import { useEffect, useMemo, useRef, useState } from 'react';
import type { QcmResult, TrousResult } from '../../shared/types';
import { DEFAULT_GRAMMAR, GrammarPanel, type GrammarSettings } from '../components/GrammarPanel';
import { Aide } from '../components/Aide';
import { LayoutPanel } from '../components/LayoutPanel';
import { analyze, annotateSheet, type GrammarView, type Labels } from '../lib/grammar';
import { SheetView } from '../components/SheetView';
import { adapt } from '../lib/api';
import { download, exportDocx, safeName } from '../lib/exportDocx';
import type { Layout, Sheet } from '../lib/sheet';
import { speak, speechSupported } from '../lib/speech';
import { guessKeywords, norm, paragraphs, sentences, withoutProperNouns } from '../lib/text';
import { buildQcm, buildSpacing, buildTrous } from './builders';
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
  // QCM
  const [qcmOpt, setQcmOpt] = useState({ nbQcm: 5, nbQuestions: 3, includeText: true });
  const [qcm, setQcm] = useState<QcmResult | null>(null);
  // Aération
  const [spaceOpt, setSpaceOpt] = useState({ sentencePerLine: true, alternateColors: false, numberSentences: false });
  // Grammaire (option disponible dans tous les modes)
  const [gram, setGram] = useState<GrammarSettings>(() => {
    try {
      return { ...DEFAULT_GRAMMAR, ...JSON.parse(localStorage.getItem('docadapt.grammaire') ?? '{}') };
    } catch {
      return DEFAULT_GRAMMAR;
    }
  });
  useEffect(() => { localStorage.setItem('docadapt.grammaire', JSON.stringify(gram)); }, [gram]);
  const [labels, setLabels] = useState<Labels | null>(null);
  const [gStatus, setGStatus] = useState<'idle' | 'busy' | 'ready' | 'error'>('idle');
  const [gProgress, setGProgress] = useState('');
  const [gError, setGError] = useState('');
  const [gTruncated, setGTruncated] = useState(false);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const runAnalysis = () => {
    setGStatus('busy');
    setGError('');
    analyze(doc.text, (d, total) => setGProgress(total > 1 ? `${d}/${total}` : ''), setLabels)
      .then((r) => {
        setLabels(r.labels);
        setGTruncated(r.truncated);
        if (r.failed) {
          setGError('Une partie du texte n’a pas pu être analysée.');
          setGStatus('error');
        } else setGStatus('ready');
      })
      .catch((e) => {
        setGError(e instanceof Error ? e.message : String(e));
        setGStatus('error');
      });
  };
  useEffect(() => {
    if (gram.enabled && gStatus === 'idle') runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gram.enabled]);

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
    if (id === 'trous') return run(() => adapt<TrousResult>({ kind: 'trous', text: doc.text, options: { nbMots } }), (r) => setKeywords(withoutProperNouns(r.mots_cles, doc.text)));
    if (id === 'qcm') return run(() => adapt<QcmResult>({ kind: 'qcm', text: doc.text, options: { niveau, ...qcmOpt } }), setQcm);
  };

  // Lance automatiquement l'adaptation à l'ouverture.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (id === 'trous' || id === 'qcm') generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sheet: Sheet | null = useMemo(() => {
    switch (id) {
      case 'trous':
        return keywords ? buildTrous(title, doc.text, keywords, trousOpt) : null;
      case 'qcm':
        return qcm ? buildQcm(title, doc.text, qcm, qcmOpt) : null;
      case 'aeration':
        return buildSpacing(title, doc.text, spaceOpt);
    }
  }, [id, title, doc.text, keywords, trousOpt, qcm, qcmOpt, spaceOpt]);

  const grammarOn = gram.enabled && !!labels && (gram.nature || gram.fonction);
  const shownSheet = useMemo(() => (sheet && grammarOn ? annotateSheet(sheet, doc.text) : sheet), [sheet, grammarOn, doc.text]);
  const grammarView: GrammarView | undefined = grammarOn
    ? {
        labels: labels!,
        nature: gram.nature,
        fonction: gram.fonction,
        mode: gram.mode,
        revealed,
        onToggle: (i) =>
          setRevealed((prev) => {
            const next = new Set(prev);
            if (next.has(i)) next.delete(i);
            else next.add(i);
            return next;
          }),
      }
    : undefined;

  const onWord =
    id === 'trous' && keywords
      ? (w: string) => setKeywords(toggle(keywords, w))
      : undefined;

  const showAnswers = adaptation.hasAnswers && answers;

  async function exportWord() {
    if (!shownSheet) return;
    const blob = await exportDocx(shownSheet, layout, showAnswers, grammarView);
    download(blob, `${safeName(shownSheet.title)}${showAnswers ? '_corrige' : ''}.docx`);
  }

  return (
    <div className="workspace">
      <aside className="options">
        {id === 'trous' && (
          <div className="panel">
            <div className="titre-ligne">
              <h3>Réglages du texte à trous</h3>
              <Aide titre="Texte à trous">
                NumAdapt propose des mots-clés qui deviennent des trous. « Nouvelle proposition » en choisit d’autres, « Choix rapide » fait un choix simple et immédiat. Ensuite, touchez un mot de la fiche pour en faire un trou, ou touchez un trou pour le retirer.
              </Aide>
            </div>
            <Num label="Nombre de mots-clés" value={nbMots} min={3} max={40} onChange={setNbMots} />
            <div className="row wrap">
              <button type="button" className="primary" disabled={busy} onClick={generate}>
                {keywords ? '🔄 Nouvelle proposition' : '✨ Choisir les mots-clés'}
              </button>
              <button type="button" disabled={busy} onClick={() => setKeywords(guessKeywords(doc.text, nbMots))} title="Choix automatique simple et immédiat">
                Choix rapide
              </button>
            </div>
            <Check label="Boîte à mots" checked={trousOpt.wordBank} onChange={(wordBank) => setTrousOpt({ ...trousOpt, wordBank })} />
            <Check label="Donner la première lettre" checked={trousOpt.firstLetter} onChange={(firstLetter) => setTrousOpt({ ...trousOpt, firstLetter })} />
            <Check label="Un seul trou par mot (1re fois)" checked={trousOpt.firstOnly} onChange={(firstOnly) => setTrousOpt({ ...trousOpt, firstOnly })} />
            {keywords && <p className="hint">Touchez un mot du texte pour en faire un trou, ou un trou pour le retirer.</p>}
          </div>
        )}

        {id === 'qcm' && (
          <div className="panel">
            <div className="titre-ligne">
              <h3>Réglages des questions</h3>
              <Aide titre="Questions">
                Choisissez le niveau de l’élève et le nombre de questions, puis cliquez sur « Nouvelles questions » pour mettre la fiche à jour. Le corrigé est dans l’onglet « Corrigé » au-dessus de la fiche.
              </Aide>
            </div>
            <Niveau value={niveau} onChange={setNiveau} />
            <Num label="Questions à choix multiple" value={qcmOpt.nbQcm} min={0} max={15} onChange={(nbQcm) => setQcmOpt({ ...qcmOpt, nbQcm })} />
            <Num label="Questions ouvertes" value={qcmOpt.nbQuestions} min={0} max={10} onChange={(nbQuestions) => setQcmOpt({ ...qcmOpt, nbQuestions })} />
            <Check label="Mettre le texte avant les questions" checked={qcmOpt.includeText} onChange={(includeText) => setQcmOpt({ ...qcmOpt, includeText })} />
            <button type="button" className="primary" disabled={busy} onClick={generate}>
              {qcm ? '🔄 Nouvelles questions' : '✨ Générer les questions'}
            </button>
          </div>
        )}

        {id === 'aeration' && (
          <div className="panel">
            <div className="titre-ligne">
              <h3>Écouter le texte</h3>
              <Aide titre="Écouter">
                « Tout lire » lit le texte en entier. Les flèches lisent la phrase précédente ou suivante. Baissez la vitesse si l’élève a besoin de plus de temps. La voix dépend de l’appareil utilisé.
              </Aide>
            </div>
            {speechSupported() ? <Player text={doc.text} /> : <p className="hint">La lecture à voix haute n’est pas disponible sur ce navigateur.</p>}
            <h4>Mise en page</h4>
            <Check label="Une phrase par ligne" checked={spaceOpt.sentencePerLine} onChange={(sentencePerLine) => setSpaceOpt({ ...spaceOpt, sentencePerLine })} />
            <Check label="Numéroter les phrases" checked={spaceOpt.numberSentences} onChange={(numberSentences) => setSpaceOpt({ ...spaceOpt, numberSentences })} />
            <Check label="Alterner deux couleurs" checked={spaceOpt.alternateColors} onChange={(alternateColors) => setSpaceOpt({ ...spaceOpt, alternateColors })} />
          </div>
        )}

        <GrammarPanel
          settings={gram}
          onChange={setGram}
          status={gStatus}
          progress={gProgress}
          error={gError}
          truncated={gTruncated}
          onRetry={runAnalysis}
          noText={id === 'qcm' && !qcmOpt.includeText}
        />

        <LayoutPanel layout={layout} onChange={onLayout} open={id === 'aeration'} />
      </aside>

      <section className="result">
        <div className="toolbar">
          {adaptation.hasAnswers && (
            <>
            <div className="segmented" role="group" aria-label="Version">
              <button type="button" aria-pressed={!answers} onClick={() => setAnswers(false)}>
                Version élève
              </button>
              <button type="button" aria-pressed={answers} onClick={() => setAnswers(true)}>
                Corrigé
              </button>
            </div>
            <Aide titre="Version élève et corrigé">
              « Version élève » montre la fiche à donner à l’élève. « Corrigé » affiche les réponses : imprimez-le séparément pour vous.
            </Aide>
            </>
          )}
          <span className="grow" />
          <button type="button" disabled={!sheet} onClick={() => window.print()}>
            🖨️ Imprimer / PDF
          </button>
          <button type="button" disabled={!sheet} onClick={exportWord}>
            📝 Word
          </button>
          <Aide titre="Imprimer ou enregistrer">
            « Imprimer / PDF » ouvre l’impression : choisissez une imprimante, ou « Enregistrer au format PDF ». « Word » télécharge la fiche pour la modifier dans un traitement de texte. Seule la fiche est imprimée, pas les réglages.
          </Aide>
        </div>
        {busy && (
          <p className="status busy" role="status">
            NumAdapt prépare l’adaptation…
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
            {id === 'trous' && ' Vous pouvez utiliser le bouton « Choix rapide ».'}
          </p>
        )}
        {shownSheet ? (
          <div className="sheet-wrap">
            <SheetView sheet={shownSheet} layout={layout} answers={showAnswers} onWord={showAnswers || (grammarView && gram.mode === 'clic') ? undefined : onWord} grammar={grammarView} />
          </div>
        ) : (
          !busy && !error && <p className="placeholder">Le résultat apparaîtra ici.</p>
        )}
      </section>
    </div>
  );
}

/** Lecteur : tout le texte, ou phrase par phrase, avec vitesse réglable. */
function Player({ text }: { text: string }) {
  const all = useMemo(() => paragraphs(text).flatMap(sentences), [text]);
  const [rate, setRate] = useState(0.8);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  const play = (parts: string[], from?: number) => {
    stopRef.current?.();
    setPlaying(true);
    stopRef.current = speak(parts, rate, from === undefined ? undefined : () => setIdx(from), () => setPlaying(false));
  };
  const sentence = (i: number) => {
    const k = Math.max(0, Math.min(all.length - 1, i));
    setIdx(k);
    play([all[k]], k);
  };

  return (
    <div className="player">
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
