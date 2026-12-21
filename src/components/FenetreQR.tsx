import qrcode from 'qrcode-generator';
import { useEffect, useRef, useState } from 'react';
import { adresseRelais, ouvrirRelais, releverPhoto } from '../lib/relais';

interface Props {
  onPhoto: (photo: Blob) => void;
  /** « Utiliser cet ordinateur » : ouvre le sélecteur de fichiers habituel. */
  onLocal: () => void;
  onFermer: () => void;
}

/** Ordinateur : QR code pour prendre la photo avec le téléphone (comme Scan Manuscrit). */
export function FenetreQR({ onPhoto, onLocal, onFermer }: Props) {
  const toile = useRef<HTMLCanvasElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const [etat, setEtat] = useState<{ texte: string; classe?: 'ok' | 'erreur' }>({ texte: 'Préparation du QR code…' });

  useEffect(() => {
    fermer.current?.focus();
    let fini = false;
    let minuteur: ReturnType<typeof setTimeout> | undefined;

    const dessiner = (texte: string) => {
      const t = toile.current;
      if (!t) return;
      const qr = qrcode(0, 'M');
      qr.addData(texte);
      qr.make();
      const n = qr.getModuleCount(), marge = 4;
      const k = Math.floor(t.width / (n + 2 * marge)), dec = Math.floor((t.width - k * n) / 2);
      const ctx = t.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, t.width, t.height);
      ctx.fillStyle = '#000';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect(dec + x * k, dec + y * k, k, k);
      t.setAttribute('aria-label', 'QR code à scanner avec le téléphone. Adresse : ' + texte);
    };

    const ouvrir = async () => {
      setEtat({ texte: 'Préparation du QR code…' });
      try {
        const code = await ouvrirRelais();
        if (fini) return;
        dessiner(adresseRelais(code));
        setEtat({ texte: 'En attente de la photo du téléphone…' });
        relever(code);
      } catch (e) {
        if (!fini) setEtat({ texte: `${e instanceof Error ? e.message : 'Erreur.'} Vérifiez la connexion, ou utilisez cet ordinateur.`, classe: 'erreur' });
      }
    };

    const relever = async (code: string) => {
      if (fini) return;
      try {
        const r = await releverPhoto(code);
        if (fini) return;
        if (r === 'expire') return ouvrir(); // relais expiré : nouveau QR code
        if (r) {
          setEtat({ texte: '✓ Photo reçue.', classe: 'ok' });
          onPhoto(r);
          return;
        }
      } catch {
        /* coupure passagère : on réessaie */
      }
      minuteur = setTimeout(() => relever(code), 2000);
    };

    ouvrir();
    return () => {
      fini = true;
      clearTimeout(minuteur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="fenetre"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-titre"
      onKeyDown={(e) => e.key === 'Escape' && onFermer()}
      onClick={(e) => e.target === e.currentTarget && onFermer()}
    >
      <div className="fenetre-boite">
        <p className="fenetre-titre" id="qr-titre">
          Prenez la photo avec votre téléphone
        </p>
        <ol className="qr-etapes">
          <li>Ouvrez l’appareil photo du téléphone et visez ce QR code.</li>
          <li>Touchez le lien qui apparaît, puis « Prendre la photo ».</li>
          <li>La photo arrive ici toute seule.</li>
        </ol>
        <div className="qr-zone">
          <canvas ref={toile} width={264} height={264} role="img" aria-label="QR code à scanner avec le téléphone" />
        </div>
        <p className={`qr-etat ${etat.classe ?? ''}`} role="status" aria-live="polite">
          {etat.texte}
        </p>
        <div className="row wrap qr-boutons">
          <button type="button" onClick={onLocal}>
            Utiliser cet ordinateur
          </button>
          <button type="button" ref={fermer} onClick={onFermer}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
