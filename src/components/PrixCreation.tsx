import { useEffect, useState } from 'react';
import { lirePrix, PRIX_CHANGE, type Prix } from '../lib/api';

/** Prix de la prochaine création, affiché avant de la lancer. Rien si le serveur ne le donne pas. */
export function PrixCreation() {
  const [p, setP] = useState<Prix | null>(null);
  useEffect(() => {
    const relire = () => void lirePrix().then(setP);
    relire();
    window.addEventListener(PRIX_CHANGE, relire);
    return () => window.removeEventListener(PRIX_CHANGE, relire);
  }, []);
  if (!p) return null;
  const cout = `${p.prix} ${p.nom[p.prix > 1 ? 1 : 0]}`;
  return (
    <p className="hint" role="status">
      Prochaine création (texte à trous ou questions) : {cout}
      {p.lectures > 1 && `, pour ${p.lectures} documents importés`}.
    </p>
  );
}
