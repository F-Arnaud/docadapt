import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { QcmResult, TrousResult } from '../../shared/types';
import { DEFAULT_GRAMMAR, GrammarPanel, type GrammarSettings } from '../components/GrammarPanel';
import { Aide } from '../components/Aide';
import { LayoutPanel } from '../components/LayoutPanel';
import { analysePayee, analyze, annotateSheet, mesurer, type GrammarView, type Labels } from '../lib/grammar';
import { SheetView } from '../components/SheetView';
import { PrixCreation } from '../components/PrixCreation';
import { adapt } from '../lib/api';
import { download, exportDocx, safeName } from '../lib/exportDocx';
import type { Layout, Sheet } from '../lib/sheet';
import { guessKeywords, norm, withoutProperNouns } from '../lib/text';
import { buildComplet, type SpacingOptions, type TrousOptions } from './builders';
import { FeuillesA4 } from '../components/FeuillesA4';
import { PageCounter } from '../components/PageCounter';
import type { Doc } from '../components/DocInput';

interface Props {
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

/** Réglage mémorisé sur l'appareil. */
function useStored<T>(key: string, fallback: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return typeof fallback === 'object' && fallback ? { ...fallback, ...parsed } : parsed;
    } catch {
      return fallback;
    }
  });
  useEffect(() => { localStorage.setItem(key, JSON.stringify(v)); }, [key, v]);
  return [v, setV] as const;
}

/** Carte d'option qu'on active d'une case : son contenu n'apparaît que si elle est cochée. */
function Module({ icon, nom, on, onToggle, aide, children }: { icon: string; nom: string; on: boolean; onToggle: (v: boolean) => void; aide: string; children: ReactNode }) {
  return (
    <div className={`panel module${on ? ' actif' : ''}`}>
      <div className="titre-ligne">
        <label className="check module-titre">
          <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
          <span aria-hidden="true">{icon}</span> {nom}
        </label>
        <Aide titre={nom}>{aide}</Aide>
      </div>
      {on && <div className="module-corps">{children}</div>}
    </div>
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

export function Workspace({ doc, layout, onLayout }: Props) {
  const title = doc.title.trim() || 'Document adapté';
  const [busy, setBusy] = useState<'' | 'trous' | 'qcm'>('');
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState(false);
  const [niveau, setNiveau] = useStored('docadapt.niveau', '6e');

  // Les options activées et leurs réglages sont gardés sur l'appareil.
  const [useTrous, setUseTrous] = useStored('docadapt.trous', false);
  const [useQuestions, setUseQuestions] = useStored('docadapt.questions', false);
  const [nbMots, setNbMots] = useStored('docadapt.nbMots', 12);
  const [trousOpt, setTrousOpt] = useStored<TrousOptions>('docadapt.trousOpt', { firstOnly: false, wordBank: true, firstLetter: false });
  const [qcmOpt, setQcmOpt] = useStored('docadapt.qcmOpt', { nbQcm: 5, nbQuestions: 3, includeText: true });
  const [spaceOpt, setSpaceOpt] = useStored<SpacingOptions>('docadapt.presentation', { sentencePerLine: false, alternateColors: false, numberSentences: false });
  const [keywords, setKeywords] = useState<string[] | null>(null);
  const [pages, setPages] = useState(1);
  const [qcm, setQcm] = useState<QcmResult | null>(null);

  // Grammaire
  const [gram, setGram] = useStored<GrammarSettings>('docadapt.grammaire', DEFAULT_GRAMMAR);
  const [labels, setLabels] = useState<Labels | null>(null);
  const [gStatus, setGStatus] = useState<'idle' | 'busy' | 'ready' | 'error'>('idle');
  const [gProgress, setGProgress] = useState('');
  const [gError, setGError] = useState('');
  const [gTruncated, setGTruncated] = useState(false);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const mesure = useMemo(() => mesurer(doc.text), [doc.text]);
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
  // Une analyse déjà payée s'affiche toute seule ; une nouvelle attend le bouton, qui annonce son prix.
  useEffect(() => {
    if (gram.enabled && gStatus === 'idle' && analysePayee(doc.text)) runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gram.enabled]);

  async function run<T>(kind: 'trous' | 'qcm', fn: () => Promise<T>, apply: (r: T) => void) {
    setBusy(kind);
    setError('');
    try {
      apply(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }
  const genTrous = () =>
    run('trous', () => adapt<TrousResult>({ kind: 'trous', text: doc.text, options: { nbMots } }), (r) => setKeywords(withoutProperNouns(r.mots_cles, doc.text)));
  const genQcm = () => run('qcm', () => adapt<QcmResult>({ kind: 'qcm', text: doc.text, options: { niveau, ...qcmOpt } }), setQcm);

  // Une option cochée (ou déjà cochée à l'ouverture) prépare son contenu tout de suite.
  useEffect(() => {
    if (useTrous && !keywords && !busy) genTrous();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useTrous]);
  useEffect(() => {
    if (useQuestions && !qcm && busy !== 'qcm') genQcm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useQuestions]);

  const sheet: Sheet = useMemo(
    () =>
      buildComplet(title, doc.text, {
        keywords: useTrous ? keywords : null,
        trous: trousOpt,
        spacing: spaceOpt,
        qcm: useQuestions ? qcm : null,
        includeText: !useQuestions || qcmOpt.includeText,
      }),
    [title, doc.text, keywords, trousOpt, qcm, qcmOpt.includeText, spaceOpt, useTrous, useQuestions],
  );

  const grammarOn = gram.enabled && !!labels && (gram.nature || gram.fonction);
  const shownSheet = useMemo(() => (grammarOn ? annotateSheet(sheet, doc.text) : sheet), [sheet, grammarOn, doc.text]);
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

  const onWord = useTrous && keywords ? (w: string) => setKeywords(toggle(keywords, w)) : undefined;
  const hasAnswers = (useTrous && !!keywords) || (useQuestions && !!qcm);
  const showAnswers = hasAnswers && answers;

  async function exportWord() {
    const blob = await exportDocx(shownSheet, layout, showAnswers, grammarView);
    download(blob, `${safeName(shownSheet.title)}${showAnswers ? '_corrige' : ''}.docx`);
  }

  return (
    <div className="workspace">
      <aside className="options" aria-label="Options de la fiche">
        <p className="options-intro">Cochez ce que vous voulez sur la fiche :</p>
        <PrixCreation />

        <Module
          icon="🧩"
          nom="Texte à trous"
          on={useTrous}
          onToggle={setUseTrous}
          aide="TextEduc propose des mots-clés qui deviennent des trous. « Nouvelle proposition » en choisit d’autres, « Choix rapide » fait un choix simple et immédiat. Touchez un mot de la fiche pour en faire un trou, ou un trou pour le retirer."
        >
          <Num label="Nombre de mots-clés" value={nbMots} min={3} max={40} onChange={setNbMots} />
          <div className="row wrap">
            <button type="button" className="primary" disabled={!!busy} onClick={genTrous}>
              {keywords ? '🔄 Nouvelle proposition' : '✨ Choisir les mots-clés'}
            </button>
            <button type="button" disabled={!!busy} onClick={() => setKeywords(guessKeywords(doc.text, nbMots))} title="Choix automatique simple et immédiat">
              Choix rapide
            </button>
          </div>
          <Check label="Boîte à mots" checked={trousOpt.wordBank} onChange={(wordBank) => setTrousOpt({ ...trousOpt, wordBank })} />
          <Check label="Donner la première lettre" checked={trousOpt.firstLetter} onChange={(firstLetter) => setTrousOpt({ ...trousOpt, firstLetter })} />
          <Check label="Un seul trou par mot (1re fois)" checked={trousOpt.firstOnly} onChange={(firstOnly) => setTrousOpt({ ...trousOpt, firstOnly })} />
        </Module>

        <Module
          icon="✅"
          nom="Questions et QCM"
          on={useQuestions}
          onToggle={setUseQuestions}
          aide="Des questions à choix multiple et des questions ouvertes sont ajoutées après le texte. Changez le niveau ou le nombre de questions, puis cliquez sur « Nouvelles questions »."
        >
          <Niveau value={niveau} onChange={setNiveau} />
          <Num label="Questions à choix multiple" value={qcmOpt.nbQcm} min={0} max={15} onChange={(nbQcm) => setQcmOpt({ ...qcmOpt, nbQcm })} />
          <Num label="Questions ouvertes" value={qcmOpt.nbQuestions} min={0} max={10} onChange={(nbQuestions) => setQcmOpt({ ...qcmOpt, nbQuestions })} />
          <Check label="Garder le texte avant les questions" checked={qcmOpt.includeText} onChange={(includeText) => setQcmOpt({ ...qcmOpt, includeText })} />
          <button type="button" className="primary" disabled={!!busy} onClick={genQcm}>
            {qcm ? '🔄 Nouvelles questions' : '✨ Générer les questions'}
          </button>
        </Module>

        <GrammarPanel
          settings={gram}
          onChange={setGram}
          status={gStatus}
          progress={gProgress}
          error={gError}
          truncated={gTruncated}
          payee={analysePayee(doc.text)}
          mesure={mesure}
          onAnalyse={runAnalysis}
          noText={useQuestions && !qcmOpt.includeText}
        />

        <LayoutPanel layout={layout} onChange={onLayout}>
          <Check label="Une phrase par ligne" checked={spaceOpt.sentencePerLine} onChange={(sentencePerLine) => setSpaceOpt({ ...spaceOpt, sentencePerLine })} />
          {spaceOpt.sentencePerLine && (
            <Check label="Numéroter les phrases" checked={spaceOpt.numberSentences} onChange={(numberSentences) => setSpaceOpt({ ...spaceOpt, numberSentences })} />
          )}
          <Check label="Alterner deux couleurs" checked={spaceOpt.alternateColors} onChange={(alternateColors) => setSpaceOpt({ ...spaceOpt, alternateColors })} />
        </LayoutPanel>

        <a className="options-pied" href="#fiche">
          <span>
            📄 <strong>{pages}</strong> page{pages > 1 ? 's' : ''} A4
          </span>
          <span>Voir la fiche ↓</span>
        </a>
      </aside>

      <section className="result" id="fiche">
        <div className="toolbar">
          {hasAnswers && (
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
          <PageCounter pages={pages} />
          <button type="button" onClick={() => window.print()}>
            🖨️ Imprimer / PDF
          </button>
          <button type="button" onClick={exportWord}>
            📝 Word
          </button>
          <Aide titre="Imprimer ou enregistrer">
            « Imprimer / PDF » ouvre l’impression : choisissez une imprimante, ou « Enregistrer au format PDF ». « Word » télécharge la fiche pour la modifier dans un traitement de texte. Seule la fiche est imprimée, pas les réglages.
          </Aide>
        </div>
        {busy && (
          <p className="status busy" role="status">
            {busy === 'trous' ? 'TextEduc choisit les mots-clés…' : 'TextEduc prépare les questions…'}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
            {useTrous && !keywords && ' Pour les trous, vous pouvez utiliser le bouton « Choix rapide ».'}
          </p>
        )}
        <div className="sheet-wrap">
          <FeuillesA4
            deps={[shownSheet, layout, showAnswers, grammarOn, labels, gram.nature, gram.fonction, gram.mode, revealed]}
            onPages={setPages}
          >
            <SheetView sheet={shownSheet} layout={layout} answers={showAnswers} onWord={showAnswers || (grammarView && gram.mode === 'clic') ? undefined : onWord} grammar={grammarView} />
          </FeuillesA4>
        </div>
      </section>
    </div>
  );
}
