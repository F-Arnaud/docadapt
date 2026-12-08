import { useEffect, useState } from 'react';
import { ADAPTATIONS, type AdaptationId } from './adaptations/catalog';
import { Workspace } from './adaptations/Workspace';
import { DocInput, type Doc } from './components/DocInput';
import { getAccessCode, setAccessCode } from './lib/api';
import { DEFAULT_LAYOUT, type Layout } from './lib/sheet';

type Step = 'menu' | 'doc' | 'result';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

const inIframe = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

export default function App() {
  const [step, setStep] = useState<Step>('menu');
  const [choice, setChoice] = useState<AdaptationId | null>(null);
  const [doc, setDoc] = useState<Doc>(() => load('docadapt.doc', { title: '', text: '' }));
  const [layout, setLayout] = useState<Layout>(() => load('docadapt.layout', DEFAULT_LAYOUT));
  const [code, setCode] = useState(getAccessCode);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => { localStorage.setItem('docadapt.layout', JSON.stringify(layout)); }, [layout]);
  useEffect(() => { localStorage.setItem('docadapt.doc', JSON.stringify(doc)); }, [doc]);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const adaptation = ADAPTATIONS.find((a) => a.id === choice);
  const ready = doc.text.trim().length >= 20;

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => setStep('menu')}>
          <img src="/icon.svg" alt="" width={32} height={32} /> DocAdapt
        </button>
        <nav className="crumbs" aria-label="Étapes">
          <span className={step === 'menu' ? 'on' : ''}>1. Adaptation</span>
          <span className={step === 'doc' ? 'on' : ''}>2. Document</span>
          <span className={step === 'result' ? 'on' : ''}>3. Résultat</span>
        </nav>
        <span className="grow" />
        {inIframe && (
          <a className="link small" href={window.location.href} target="_blank" rel="noopener">
            Plein écran ↗
          </a>
        )}
        <button type="button" className="icon" aria-label="Réglages" onClick={() => setShowSettings((s) => !s)}>
          ⚙️
        </button>
      </header>

      {showSettings && (
        <div className="panel settings">
          <label className="field">
            <span>Code d’accès (si l’administrateur en a défini un)</span>
            <input
              type="password"
              value={code}
              autoComplete="off"
              onChange={(e) => {
                setCode(e.target.value);
                setAccessCode(e.target.value);
              }}
            />
          </label>
          <p className="hint">Les documents sont lus dans votre navigateur. Seul le texte est envoyé à l’IA (Mistral, hébergée en Europe) pour les adaptations qui en ont besoin.</p>
        </div>
      )}

      <main>
        {step === 'menu' && (
          <>
            <h1 className="page-title">Quelle adaptation voulez-vous faire ?</h1>
            <div className="cards">
              {ADAPTATIONS.map((a) => (
                <button
                  type="button"
                  key={a.id}
                  className="card"
                  onClick={() => {
                    setChoice(a.id);
                    setStep('doc');
                  }}
                >
                  <span className="card-icon" aria-hidden>
                    {a.icon}
                  </span>
                  <span className="card-name">{a.name}</span>
                  <span className="card-desc">{a.description}</span>
                  {a.ai && <span className="badge">IA</span>}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 'doc' && adaptation && (
          <>
            <h1 className="page-title">
              {adaptation.icon} {adaptation.name} : votre document
            </h1>
            <DocInput doc={doc} onChange={setDoc} />
            <div className="row actions">
              <button type="button" onClick={() => setStep('menu')}>
                ← Changer d’adaptation
              </button>
              {doc.text && (
                <button type="button" className="link" onClick={() => setDoc({ title: '', text: '' })}>
                  Effacer le document
                </button>
              )}
              <span className="grow" />
              <button type="button" className="primary big" disabled={!ready} onClick={() => setStep('result')}>
                Adapter →
              </button>
            </div>
          </>
        )}

        {step === 'result' && adaptation && (
          <>
            <div className="row result-head">
              <button type="button" onClick={() => setStep('doc')}>
                ← Document
              </button>
              <h1 className="page-title">
                {adaptation.icon} {adaptation.name}
              </h1>
              <span className="grow" />
              <label className="field inline switcher">
                <span>Autre adaptation</span>
                <select value={adaptation.id} onChange={(e) => setChoice(e.target.value as AdaptationId)}>
                  {ADAPTATIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Workspace key={adaptation.id + doc.text.length} adaptation={adaptation} doc={doc} layout={layout} onLayout={setLayout} />
          </>
        )}
      </main>
    </div>
  );
}
