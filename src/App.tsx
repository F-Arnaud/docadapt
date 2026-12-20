import { useEffect, useState } from 'react';
import { ADAPTATIONS, type AdaptationId } from './adaptations/catalog';
import { Workspace } from './adaptations/Workspace';
import { Aide, AideVisible } from './components/Aide';
import { DocInput, type Doc } from './components/DocInput';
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

const fsSupported = typeof document !== 'undefined' && !!document.fullscreenEnabled;

const TAILLE_MIN = 87.5;
const TAILLE_MAX = 150;
const TAILLE_PAS = 12.5;

export default function App() {
  const [step, setStep] = useState<Step>('menu');
  const [choice, setChoice] = useState<AdaptationId | null>(null);
  const [doc, setDoc] = useState<Doc>(() => load('docadapt.doc', { title: '', text: '' }));
  const [layout, setLayout] = useState<Layout>(() => load('docadapt.layout', DEFAULT_LAYOUT));

  useEffect(() => { localStorage.setItem('docadapt.layout', JSON.stringify(layout)); }, [layout]);
  useEffect(() => { localStorage.setItem('docadapt.doc', JSON.stringify(doc)); }, [doc]);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  // Bulles d'aide : affichées par défaut, masquables et réactivables (mémorisé sur l'appareil).
  const [aide, setAide] = useState(() => localStorage.getItem('docadapt.aide') !== 'non');
  const [guideFerme, setGuideFerme] = useState(() => localStorage.getItem('docadapt.guide') === 'ferme');
  useEffect(() => { localStorage.setItem('docadapt.aide', aide ? 'oui' : 'non'); }, [aide]);
  useEffect(() => { localStorage.setItem('docadapt.guide', guideFerme ? 'ferme' : 'ouvert'); }, [guideFerme]);
  const basculerAide = () => {
    if (!aide) setGuideFerme(false);
    setAide(!aide);
  };

  // Affichage (même principe que les autres applis NumEduc) : taille du texte et contraste, mémorisés sur l'appareil.
  const [affichageOuvert, setAffichageOuvert] = useState(false);
  const [taille, setTaille] = useState(() => {
    const t = Number(localStorage.getItem('docadapt.taille'));
    return t >= TAILLE_MIN && t <= TAILLE_MAX ? t : 100;
  });
  const [contraste, setContraste] = useState(() => localStorage.getItem('docadapt.contraste') === 'oui');
  useEffect(() => {
    const html = document.documentElement;
    html.style.fontSize = taille === 100 ? '' : `${taille}%`;
    if (contraste) html.setAttribute('data-contrast', 'high');
    else html.removeAttribute('data-contrast');
    localStorage.setItem('docadapt.taille', String(taille));
    localStorage.setItem('docadapt.contraste', contraste ? 'oui' : 'non');
  }, [taille, contraste]);
  const changerTaille = (sens: -1 | 1) =>
    setTaille((t) => Math.min(TAILLE_MAX, Math.max(TAILLE_MIN, t + sens * TAILLE_PAS)));

  // Plein écran du navigateur (il faut un geste de l'utilisateur : bouton dans la barre du haut).
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const maj = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', maj);
    return () => document.removeEventListener('fullscreenchange', maj);
  }, []);
  const basculerFs = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  };

  const adaptation = ADAPTATIONS.find((a) => a.id === choice);
  const ready = doc.text.trim().length >= 20;

  return (
    <AideVisible.Provider value={aide}>
    <div className={`app step-${step}`}>
      <header className="ne-entete">
        <div className="ne-barre">
          {!inIframe && (
            <a className="ne-retour" href="https://numeduc.fr/">
              <span aria-hidden="true">←</span> <span className="ne-txt">numeduc.fr</span>
              <span className="ne-cache"> : retour au site</span>
            </a>
          )}
          <button type="button" className="ne-marque" onClick={() => setStep('menu')}>
            <img src="/icon.svg" alt="" width={44} height={44} />
            <span>
              <span className="ne-nom">Text<em>Educ</em></span>
              <span className="ne-sous">Textes adaptés par NumEduc</span>
            </span>
          </button>
          <nav className="ne-onglets ne-etapes" aria-label="Étapes">
            <span aria-current={step === 'menu' ? 'step' : undefined}>1. Adaptation</span>
            <span aria-current={step === 'doc' ? 'step' : undefined}>2. Document</span>
            <span aria-current={step === 'result' ? 'step' : undefined}>3. Résultat</span>
          </nav>
          <span className="ne-espace" />
          <button
            type="button"
            className="ne-btn ne-aa"
            aria-expanded={affichageOuvert}
            aria-controls="ne-affichage"
            onClick={() => setAffichageOuvert((o) => !o)}
          >
            Aa<span className="ne-cache"> : réglages d’affichage</span>
          </button>
          <div id="ne-affichage" className={`ne-affichage${affichageOuvert ? ' ouvert' : ''}`} role="group" aria-label="Affichage">
            <button type="button" className="ne-btn" onClick={() => changerTaille(-1)} disabled={taille <= TAILLE_MIN} aria-label="Diminuer la taille du texte">
              A−
            </button>
            <button type="button" className="ne-btn" onClick={() => changerTaille(1)} disabled={taille >= TAILLE_MAX} aria-label="Agrandir la taille du texte">
              A+
            </button>
            <button type="button" className="ne-btn" aria-pressed={contraste} onClick={() => setContraste((c) => !c)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" />
              </svg>
              Contraste
            </button>
            <button
              type="button"
              className="ne-btn"
              title="Réinitialiser l’affichage"
              onClick={() => {
                setTaille(100);
                setContraste(false);
              }}
            >
              <span aria-hidden="true">↺</span>
              <span className="ne-mobile" aria-hidden="true">Réinitialiser</span>
              <span className="ne-cache">Réinitialiser l’affichage</span>
            </button>
          </div>
          <button type="button" className="ne-btn" aria-pressed={aide} onClick={basculerAide} title={aide ? 'Masquer les bulles d’aide' : 'Afficher les bulles d’aide'}>
            <span aria-hidden="true">?</span> <span className="ne-txt">Aide</span>
          </button>
          {fsSupported ? (
            <button type="button" className="ne-btn" aria-pressed={fs} onClick={basculerFs}>
              <span aria-hidden="true">{fs ? '🗗' : '⛶'}</span> <span className="ne-txt">{fs ? 'Quitter le plein écran' : 'Plein écran'}</span>
            </button>
          ) : (
            inIframe && (
              <a className="ne-btn" href={window.location.href} target="_blank" rel="noopener">
                <span aria-hidden="true">↗</span> <span className="ne-txt">Plein écran</span>
              </a>
            )
          )}
        </div>
      </header>

      <main>
        {step === 'menu' && (
          <>
            {aide && !guideFerme && (
              <section className="guide" aria-labelledby="guide-titre">
                <h2 id="guide-titre">Comment ça marche ?</h2>
                <ol>
                  <li><strong>Choisissez l’adaptation</strong> ci-dessous.</li>
                  <li><strong>Ajoutez le document</strong> : un fichier Word ou PDF, une photo de la page, ou le texte collé.</li>
                  <li><strong>Relisez la fiche</strong>, ajustez-la, puis imprimez-la ou enregistrez-la.</li>
                </ol>
                <p className="hint">Les boutons <span className="aide-exemple" aria-hidden>?</span> expliquent chaque réglage. Le bouton « Aide » en haut les masque ou les réaffiche. N’envoyez pas de document contenant le nom d’un élève.</p>
                <button type="button" className="primary" onClick={() => setGuideFerme(true)}>
                  J’ai compris
                </button>
              </section>
            )}
            <div className="titre-ligne">
              <h1 className="page-title">Quelle adaptation voulez-vous faire ?</h1>
              <Aide titre="Choisir l’adaptation">
                Touchez une carte pour commencer. Vous pourrez changer d’adaptation plus tard sans perdre votre document.
              </Aide>
            </div>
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
                </button>
              ))}
            </div>
          </>
        )}

        {step === 'doc' && adaptation && (
          <>
            <div className="titre-ligne">
              <h1 className="page-title">
                {adaptation.icon} {adaptation.name} : votre document
              </h1>
              <Aide titre="Ajouter le document">
                Importez un fichier ou prenez la page en photo : le texte apparaît dans la grande zone. Relisez-le et corrigez les erreurs de lecture avant de cliquer sur « Adapter ».
              </Aide>
            </div>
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
              {!ready && <span className="hint">Ajoutez un texte d’au moins 20 caractères.</span>}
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
              <Aide titre="Le résultat">
                À gauche, les réglages ; à droite, la fiche. Relisez toujours la fiche avant de la donner à l’élève : vous pouvez la retoucher, puis l’imprimer ou l’exporter en Word.
              </Aide>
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
    </AideVisible.Provider>
  );
}
