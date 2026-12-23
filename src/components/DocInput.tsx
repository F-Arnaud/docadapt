import { useRef, useState } from 'react';
import { Aide } from './Aide';
import { Cadrage } from './Cadrage';
import { FenetreQR } from './FenetreQR';
import { ConseilsPhoto } from './PageTelephone';
import { ocr, signalerImport } from '../lib/api';
import { cleanText, importFile } from '../lib/importFile';
import { chargerImage } from '../lib/photo';
import { surOrdinateur } from '../lib/relais';

export interface Doc {
  title: string;
  text: string;
}

interface Props {
  doc: Doc;
  onChange: (d: Doc) => void;
}

/** Titre proposé : la première ligne si elle ressemble à un titre, sinon le nom du fichier. */
function guessTitle(text: string, fileName: string): string {
  const first = text.split('\n')[0].trim();
  if (first.length >= 3 && first.length <= 80 && !/[.,;:]$/.test(first)) return first;
  return stripExt(fileName);
}

const stripExt = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

export function DocInput({ doc, onChange }: Props) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  // Photo à cadrer (même fonctionnement que Scan Manuscrit), fenêtre du QR code sur ordinateur.
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [qr, setQr] = useState(false);
  const [lecture, setLecture] = useState(false);

  async function ouvrirPhoto(f: Blob) {
    setError('');
    setStatus('');
    try {
      setPhoto(await chargerImage(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Lit le texte de la page redressée ; il s'ajoute à la suite s'il y avait déjà un texte (page suivante). */
  async function lirePhoto(dataUrl: string) {
    setLecture(true);
    setError('');
    setStatus('Lecture du texte de la photo… quelques secondes.');
    try {
      const suite = !!doc.text.trim();
      const text = cleanText((await ocr(dataUrl, suite ? 'suite' : 'nouveau')).text).normalize('NFC');
      if (!text.trim()) throw new Error('Aucun texte n’a été trouvé sur cette photo.');
      onChange({ title: doc.title || guessTitle(text, 'Photo'), text: suite ? `${doc.text.trimEnd()}\n\n${text}` : text });
      setPhoto(null);
      setStatus(suite ? 'Texte de la photo ajouté à la suite. Relisez-le et corrigez les mots mal lus.' : 'Texte de la photo lu. Relisez-le et corrigez les mots mal lus.');
    } catch (e) {
      setStatus('');
      setError(`${e instanceof Error ? e.message : String(e)} Vérifiez la connexion, puis réessayez.`);
    } finally {
      setLecture(false);
    }
  }

  const prendrePhoto = () => {
    if (surOrdinateur()) setQr(true);
    else camRef.current?.click();
  };

  async function handle(file: File | undefined) {
    if (!file) return;
    if (file.type.startsWith('image/')) return ouvrirPhoto(file);
    setError('');
    setStatus('Lecture…');
    try {
      const r = await importFile(file, setStatus);
      const text = (r.via === 'ocr' ? cleanText(r.text) : r.text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()).normalize('NFC');
      if (!text) throw new Error("Aucun texte n'a été trouvé dans ce fichier.");
      if (r.via !== 'ocr') void signalerImport('nouveau');
      onChange({ title: guessTitle(text, r.name), text });
      setStatus(`« ${r.name} » importé. Vous pouvez corriger le texte ci-dessous si besoin.`);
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
        <Cadrage photo={photo} occupe={lecture} onLire={lirePhoto} onAutrePhoto={() => setPhoto(null)} />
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
            « Prendre une photo » utilise l’appareil photo du téléphone ou de la tablette ; sur ordinateur, un QR code permet de prendre la photo avec le téléphone, elle arrive ici toute seule. Vous recadrez ensuite la page avant la lecture du texte. « Choisir un fichier » accepte Word, PDF, texte et images.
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
      {!doc.text && <ConseilsPhoto />}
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
        <textarea id="doc-texte" rows={10} value={doc.text} placeholder="Collez ou importez le texte du cours, de l'exercice…" onChange={(e) => onChange({ ...doc, text: e.target.value })} />
      </div>
    </section>
  );
}
