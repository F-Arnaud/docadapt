import { useEffect, useRef, useState } from 'react';
import { Aide } from './Aide';
import { Cadrage } from './Cadrage';
import { FenetreQR } from './FenetreQR';
import { ConseilsPhoto } from './PageTelephone';
import { enCredits, ocr, usePrix, validerDocument } from '../lib/api';
import { PAGES_PAR_TRANCHE, tranches } from '../../shared/pages';
import { cleanText, importFile, pagesPdf } from '../lib/importFile';
import { chargerImage } from '../lib/photo';
import { surOrdinateur } from '../lib/relais';

export interface Doc {
  title: string;
  text: string;
}

interface Props {
  doc: Doc;
  onChange: (d: Doc) => void;
  /** Des documents ajoutés attendent d'être validés. */
  onAttente: (enAttente: boolean) => void;
}

/** Document ajouté, pas encore lu : photo cadrée (JPEG en data URL) ou fichier. */
interface Ajout {
  id: string;
  nom: string;
  image?: string;
  fichier?: File;
  /** PDF seulement. */
  pages?: number;
}

/** Anciens formats lus par l'IA sans que leurs pages puissent être comptées avant : seules les premières (une tranche) sont lues. */
const SANS_PAGES = /\.(doc|odt|rtf)$/i;
const EXTENSIONS = /\.(txt|md|docx?|pdf|odt|rtf)$/i;

/** Titre proposé : la première ligne si elle ressemble à un titre, sinon le nom du fichier. */
function guessTitle(text: string, fileName: string): string {
  const first = text.split('\n')[0].trim();
  if (first.length >= 3 && first.length <= 80 && !/[.,;:]$/.test(first)) return first;
  return stripExt(fileName);
}

const stripExt = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

export function DocInput({ doc, onChange, onAttente }: Props) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const numero = useRef(0);
  // Photo à cadrer (même fonctionnement que Scan Manuscrit), fenêtre du QR code sur ordinateur.
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [qr, setQr] = useState(false);
  // Documents ajoutés, lus seulement quand la personne les valide : c'est là que les crédits sont pris.
  const [documents, setDocuments] = useState<Ajout[]>([]);
  const [lecture, setLecture] = useState(false);
  const prixLu = usePrix();
  const prix = prixLu?.illimite ? null : prixLu; // accès formation : aucun prix à annoncer
  const cout = prix ? prix.prix * documents.reduce((n, d) => n + tranches(d.pages), 0) : 0;
  const manque = prix?.reste != null && cout > prix.reste;
  useEffect(() => onAttente(documents.length > 0), [documents.length > 0]);

  const ajouter = (d: Omit<Ajout, 'id'>) => {
    setError('');
    setStatus('');
    setDocuments((l) => [...l, { ...d, id: crypto.randomUUID() }]);
  };

  async function ouvrirPhoto(f: Blob) {
    setError('');
    setStatus('');
    try {
      setPhoto(await chargerImage(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function lire(d: Ajout): Promise<string> {
    if (d.image) return cleanText((await ocr(d.image)).text).normalize('NFC');
    const r = await importFile(d.fichier!, setStatus, d.pages);
    const text = (r.via === 'ocr' ? cleanText(r.text) : r.text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()).normalize('NFC');
    if (text.trim() && r.via !== 'ocr') await validerDocument(d.pages);
    return text;
  }

  /** Lit les documents dans l'ordre ; leur texte s'ajoute à la suite. Au premier échec, on s'arrête pour garder l'ordre des pages : ce document et les suivants restent dans la liste, sans rien coûter. */
  async function valider() {
    setLecture(true);
    setError('');
    let { title, text: complet } = doc;
    let erreur = '';
    let lus = 0;
    for (const [i, d] of documents.entries()) {
      setStatus(`Lecture de « ${d.nom} » (${i + 1} sur ${documents.length})… quelques secondes.`);
      try {
        const text = await lire(d);
        if (!text.trim()) throw new Error('aucun texte n’a été trouvé.');
        title = title || guessTitle(text, d.nom);
        complet = complet.trim() ? `${complet.trimEnd()}\n\n${text}` : text;
        onChange({ title, text: complet });
        setDocuments((l) => l.filter((x) => x.id !== d.id));
        lus++;
      } catch (e) {
        erreur = `« ${d.nom} » n’a pas été lu : ${e instanceof Error ? e.message : String(e)}`;
        break;
      }
    }
    setLecture(false);
    setError(erreur);
    setStatus(!lus ? '' : 'Texte ajouté ci-dessous. Relisez-le et corrigez les mots mal lus.');
  }

  const prendrePhoto = () => {
    if (surOrdinateur()) setQr(true);
    else camRef.current?.click();
  };

  async function handle(file: File | undefined) {
    if (!file || lecture) return;
    if (file.type.startsWith('image/')) return void ouvrirPhoto(file);
    if (!EXTENSIONS.test(file.name) && file.type !== 'text/plain') return setError('Format non pris en charge. Utilisez un fichier .txt, .docx, .pdf ou une photo.');
    if (!/\.pdf$/i.test(file.name)) return ajouter({ nom: file.name, fichier: file });
    setError('');
    setStatus('Ouverture du PDF…');
    try {
      ajouter({ nom: file.name, fichier: file, pages: await pagesPdf(file) });
    } catch (e) {
      setStatus('');
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="doc-input">
      {qr && (
        <FenetreQR
          onPhoto={(b) => {
            setQr(false);
            ouvrirPhoto(b);
          }}
          onLocal={() => {
            setQr(false);
            camRef.current?.click();
          }}
          onFermer={() => setQr(false)}
        />
      )}
      {photo ? (
        <Cadrage
          photo={photo}
          onAjouter={(image) => {
            ajouter({ nom: `Photo ${++numero.current}`, image });
            setPhoto(null);
          }}
          onAutrePhoto={() => setPhoto(null)}
        />
      ) : (
      <>
      <div
        className={`drop ${drag ? 'drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          handle(e.dataTransfer.files[0]);
        }}
      >
        <p className="titre-ligne center">
          Glissez un fichier ici, ou :
          <Aide titre="Importer">
            « Prendre une photo » utilise l’appareil photo du téléphone ou de la tablette ; sur ordinateur, un QR code permet de prendre la photo avec le téléphone, elle arrive ici toute seule. Vous recadrez ensuite la page. Rien n’est lu avant que vous validiez vos documents. « Choisir un fichier » accepte Word, PDF, texte et images.
          </Aide>
        </p>
        <div className="row wrap">
          <button type="button" className="primary" onClick={prendrePhoto}>
            📷 Prendre une photo
          </button>
          <button type="button" className="primary" onClick={() => fileRef.current?.click()}>
            📄 Choisir un fichier
          </button>
        </div>
        <p className="hint">Word (.docx, .doc), PDF, texte (.txt) ou photo d'une page.</p>
        {prix && (
          <p className="hint">
            Prix : {enCredits(prix, prix.prix)} par photo ou fichier. Pour un PDF, {enCredits(prix, prix.prix)} par tranche de {PAGES_PAR_TRANCHE} pages.
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".txt,.md,.doc,.docx,.odt,.rtf,.pdf,image/*,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
          onChange={(e) => {
            handle(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={camRef}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            handle(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {documents.length > 0 && (
        <div className="a-valider" role="group" aria-label="Documents à valider">
          <h3>Vos documents à lire</h3>
          <ul>
            {documents.map((d) => (
              <li key={d.id}>
                {d.image ? <img src={d.image} alt="" /> : <span className="icone" aria-hidden="true">📄</span>}
                <span className="nom">
                  {d.nom}
                  <small>
                    {[
                      d.pages && `${d.pages} page${d.pages > 1 ? 's' : ''}`,
                      SANS_PAGES.test(d.nom) && `${PAGES_PAR_TRANCHE} premières pages seulement (tout lire : enregistrez-le en PDF)`,
                      prix && enCredits(prix, prix.prix * tranches(d.pages)),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <button type="button" disabled={lecture} aria-label={`Retirer ${d.nom}`} onClick={() => setDocuments((l) => l.filter((x) => x.id !== d.id))}>
                  Retirer
                </button>
              </li>
            ))}
          </ul>
          <p className="hint">
            Ajoutez d’autres documents si besoin, puis validez pour lire leur texte.
            {prix && ` La première création (texte à trous ou questions) est comprise.`}
          </p>
          {prix && manque && (
            <p className="error" role="alert">
              Il vous reste {enCredits(prix, prix.reste!)}. Retirez un document, ou importez un PDF avec moins de pages.
            </p>
          )}
          <button type="button" className="primary big" disabled={lecture || manque} onClick={valider}>
            {lecture ? 'Lecture en cours…' : `Valider ${documents.length > 1 ? `mes ${documents.length} documents` : 'mon document'}${prix ? ` (${enCredits(prix, cout)})` : ''}`}
          </button>
        </div>
      )}
      {!doc.text && !documents.length && <ConseilsPhoto />}
      </>
      )}
      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span>Titre de la fiche</span>
        <input type="text" value={doc.title} placeholder="Ex. : La photosynthèse" onChange={(e) => onChange({ ...doc, title: e.target.value })} />
      </label>
      <div className="field">
        <span className="titre-ligne">
          <label htmlFor="doc-texte">Texte du document (vous pouvez aussi le coller ici)</label>
          <Aide titre="Texte du document">
            C’est ce texte qui sera adapté. Après une photo ou un PDF, relisez-le : corrigez les mots mal lus et supprimez ce qui ne doit pas apparaître (numéros de page, en-têtes…).
          </Aide>
        </span>
        <textarea id="doc-texte" rows={10} readOnly={lecture} value={doc.text} placeholder="Collez ou importez le texte du cours, de l'exercice…" onChange={(e) => onChange({ ...doc, text: e.target.value })} />
      </div>
    </section>
  );
}
