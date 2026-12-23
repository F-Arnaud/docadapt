import { enCredits, usePrix } from '../lib/api';

/** Prix de la prochaine création, affiché avant de la lancer. */
export function PrixCreation() {
  const p = usePrix();
  if (!p) return null;
  return (
    <p className="hint" role="status">
      Texte à trous ou questions : {p.comprise ? 'la première création est comprise avec vos documents.' : `${enCredits(p, p.prix)} par création.`}
    </p>
  );
}
