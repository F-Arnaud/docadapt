import { useRef, useState } from 'react';
import { photoReduite } from '../lib/photo';
import { envoyerPhoto } from '../lib/relais';

/** Téléphone : page ouverte par le QR code de l'ordinateur. La photo part directement sur l'ordinateur. */
export function PageTelephone({ code }: { code: string }) {
  const entree = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ texte: string; erreur?: boolean }>({ texte: '' });
  const [deja, setDeja] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(fichier: File | undefined) {
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) return setMessage({ texte: 'Ce fichier n’est pas une image.', erreur: true });
    setEnvoi(true);
    setMessage({ texte: 'Envoi de la photo à l’ordinateur…' });
    try {
      await envoyerPhoto(code, await photoReduite(fichier));
      setMessage({ texte: '✓ Photo envoyée. Continuez sur l’ordinateur. Pour une autre page, reprenez une photo ici.' });
      setDeja(true);
    } catch (e) {
      setMessage({ texte: `${e instanceof Error ? e.message : 'Erreur.'} Vérifiez la connexion, puis réessayez.`, erreur: true });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="page-telephone">
      <p className="surtitre">Photo pour l’ordinateur</p>
      <h1 className="hero">Prenez la page en photo</h1>
      <span className="trait" aria-hidden="true" />
      <p className="intro">La photo part directement sur l’ordinateur, où vous continuerez (cadrage, lecture du texte).</p>
      <div className="carte tel-carte">
        <button type="button" className="primary big" disabled={envoi} onClick={() => entree.current?.click()}>
          📷 {deja ? 'Prendre une autre photo' : 'Prendre la photo'}
        </button>
        <input
          ref={entree}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            envoyer(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {message.texte && (
          <p className={message.erreur ? 'error' : 'status'} role="status" aria-live="polite">
            {message.texte}
          </p>
        )}
      </div>
      <ConseilsPhoto />
    </section>
  );
}

export function ConseilsPhoto() {
  return (
    <ul className="conseils" aria-label="Conseils pour une bonne photo">
      <li>Posez la feuille à plat, sur un fond plus sombre qu’elle.</li>
      <li>Une lumière régulière, sans ombre de la main ou du téléphone.</li>
      <li>Toute la page dans le cadre : les bords seront recadrés ensuite.</li>
    </ul>
  );
}
