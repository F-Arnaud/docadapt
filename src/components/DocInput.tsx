import { useRef, useState } from 'react';
import { Aide } from './Aide';
import { cleanText, importFile } from '../lib/importFile';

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

  async function handle(file: File | undefined) {
    if (!file) return;
    setError('');
    setStatus('Lecture…');
    try {
      const r = await importFile(file, setStatus);
      const text = (r.via === 'ocr' ? cleanText(r.text) : r.text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()).normalize('NFC');
      if (!text) throw new Error("Aucun texte n'a été trouvé dans ce fichier.");
      onChange({ title: guessTitle(text, r.name), text });
      setStatus(`« ${r.name} » importé. Vous pouvez corriger le texte ci-dessous si besoin.`);
    } catch (e) {
      setStatus('');
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="doc-input">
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
            « Choisir un fichier » accepte Word, PDF et texte. « Prendre en photo » utilise l’appareil photo de la tablette ou du téléphone : cadrez bien la page, à plat et sans reflet.
          </Aide>
        </p>
        <div className="row wrap">
          <button type="button" className="primary" onClick={() => fileRef.current?.click()}>
            📄 Choisir un fichier
          </button>
          <button type="button" onClick={() => camRef.current?.click()}>
            📷 Prendre en photo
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
