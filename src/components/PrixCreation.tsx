import { enCredits, usePrix } from '../lib/api';

/** Prix de la prochaine création, affiché avant de la lancer. */
export function PrixCreation() {
  const p = usePrix();
  if (!p) return null;
  if (p.illimite)
    return (
      <p className="hint" role="status">
        Vos {p.nom[1]} : <span role="img" aria-label="illimités">∞</span>
      </p>
    );
  return (
    <p className="hint" role="status">
      Texte à trous ou questions : {p.comprise ? 'la première création est comprise avec vos documents.' : `${enCredits(p, p.prix)} par création.`}
    </p>
  );
}
