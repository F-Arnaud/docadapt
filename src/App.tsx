import { useEffect, useState } from 'react';
import { Workspace } from './adaptations/Workspace';
import { Aide, AideVisible } from './components/Aide';
import { DocInput, type Doc } from './components/DocInput';
import { PageTelephone } from './components/PageTelephone';
import { PrixCreation } from './components/PrixCreation';
import { codeRelaisDeLaPage } from './lib/relais';
import { DEFAULT_LAYOUT, type Layout } from './lib/sheet';

type Step = 'doc' | 'result';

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

const ETAPES: { id: Step; nom: string }[] = [
  { id: 'doc', nom: 'Le document' },
  { id: 'result', nom: 'La fiche' },
];

const TAILLE_MIN = 87.5;
const TAILLE_MAX = 150;
const TAILLE_PAS = 12.5;

export default function App() {
  // Page ouverte par le QR code de l'ordinateur : le téléphone ne sert qu'à prendre la photo.
  const [codeTel] = useState(codeRelaisDeLaPage);
  const [step, setStep] = useState<Step>('doc');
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

  const ready = doc.text.trim().length >= 20;
  const [attente, setAttente] = useState(false);

  return (
    <AideVisible.Provider value={aide}>
    <div className={`app ${codeTel ? 'step-doc' : `step-${step}`}`}>
      <header className="ne-entete">
        <div className="ne-barre">
          {!inIframe && (
            <a className="ne-retour" href="https://numeduc.fr/">
              <span aria-hidden="true">←</span> <span className="ne-txt">numeduc.fr</span>
              <span className="ne-cache"> : retour au site</span>
            </a>
          )}
          <button type="button" className="ne-marque" onClick={() => setStep('doc')}>
            <img src="/icon.svg" alt="" width={44} height={44} />
            <span>
              <span className="ne-nom">Text<em>Educ</em></span>
              <span className="ne-sous">Textes adaptés par NumEduc</span>
            </span>
          </button>
          <nav className="ne-onglets" aria-label="Sections de l’application">
            <button type="button" aria-current="page" onClick={() => setStep('doc')}>
              Application
            </button>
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
        {codeTel ? (
          <PageTelephone code={codeTel} />
        ) : (
        <>
        {step !== 'result' && (
          <>
            <p className="surtitre">Cours ou exercice → fiche adaptée</p>
            <h1 className="hero">Déposez, cochez, imprimez.</h1>
            <span className="trait" aria-hidden="true" />
            <p className="intro">
              Un texte de cours ou un exercice devient une fiche adaptée aux élèves à besoins particuliers : texte aéré, texte à trous, questions et grammaire, réunis sur une seule fiche.
            </p>
          </>
        )}

        <ol className="etapes" aria-label="Les étapes">
          {ETAPES.map((e, i) => {
            const actuelle = ETAPES.findIndex((x) => x.id === step);
            return (
              <li key={e.id} className={i === actuelle ? 'active' : i < actuelle ? 'fait' : undefined} aria-current={i === actuelle ? 'step' : undefined}>
                <span aria-hidden="true">{i < actuelle ? '✓' : i + 1}</span> {e.nom}
              </li>
            );
          })}
        </ol>

        {step === 'doc' && aide && !guideFerme && (
          <section className="guide" aria-labelledby="guide-titre">
            <h2 id="guide-titre">Comment ça marche ?</h2>
            <ol>
              <li><strong>Ajoutez le document</strong> : un fichier Word ou PDF, une photo de la page, ou le texte collé.</li>
              <li><strong>Cochez les options</strong> à côté de la fiche : texte à trous, questions, grammaire, présentation. Le compteur indique le nombre de pages A4.</li>
              <li><strong>Relisez la fiche</strong>, puis imprimez-la ou enregistrez-la.</li>
            </ol>
            <p className="hint">Les boutons <span className="aide-exemple" aria-hidden>?</span> expliquent chaque réglage. Le bouton « Aide » en haut les masque ou les réaffiche. N’envoyez pas de document contenant le nom d’un élève.</p>
            <button type="button" className="primary" onClick={() => setGuideFerme(true)}>
              J’ai compris
            </button>
          </section>
        )}

        {step === 'doc' && (
          <section className="carte">
            <h2 className="carte-titre">
              1. Votre document
              <Aide titre="Ajouter le document">
                Importez un fichier ou prenez la page en photo : le texte apparaît dans la grande zone. Relisez-le et corrigez les erreurs de lecture avant de cliquer sur « Adapter ».
              </Aide>
            </h2>
            <DocInput doc={doc} onChange={setDoc} onAttente={setAttente} />
            {ready && !attente && <PrixCreation />}
            <div className="row actions">
              {doc.text && (
                <button type="button" className="link" onClick={() => setDoc({ title: '', text: '' })}>
                  Effacer le document
                </button>
              )}
              <span className="grow" />
              {attente ? (
                <span className="hint">Validez vos documents, ou retirez-les, avant de continuer.</span>
              ) : (
                !ready && <span className="hint">Ajoutez un texte d’au moins 20 caractères.</span>
              )}
              <button type="button" className="primary big" disabled={!ready || attente} onClick={() => setStep('result')}>
                Adapter →
              </button>
            </div>
          </section>
        )}

        {step === 'result' && (
          <>
            <div className="row result-head">
              <button type="button" onClick={() => setStep('doc')}>
                ← Document
              </button>
              <h1 className="page-title">2. La fiche</h1>
              <Aide titre="La fiche">
                À gauche, cochez les options ; à droite, la fiche se met à jour. Relisez toujours la fiche avant de la donner à l’élève : vous pouvez la retoucher, puis l’imprimer ou l’exporter en Word.
              </Aide>
            </div>
            <Workspace key={doc.text.length} doc={doc} layout={layout} onLayout={setLayout} />
          </>
        )}
        </>
        )}
      </main>

      <footer className="pied">
        TextEduc, une application <a href="https://numeduc.fr/" target={inIframe ? '_top' : undefined}>NumEduc</a> ·{' '}
        <a href="https://numeduc.fr/confidentialite#texteduc" target={inIframe ? '_top' : undefined}>Confidentialité</a>
      </footer>
    </div>
    </AideVisible.Provider>
  );
}
