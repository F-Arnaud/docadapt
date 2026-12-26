import { Aide } from './Aide';
import { enCredits, usePrix } from '../lib/api';
import { MOTS_PAR_PAGE } from '../../shared/pages';
import { LEGENDE, MAX_WORDS } from '../lib/grammar';

export interface GrammarSettings {
  enabled: boolean;
  nature: boolean;
  fonction: boolean;
  mode: 'tous' | 'clic';
}

export const DEFAULT_GRAMMAR: GrammarSettings = { enabled: false, nature: true, fonction: false, mode: 'tous' };

interface Props {
  settings: GrammarSettings;
  onChange: (s: GrammarSettings) => void;
  status: 'idle' | 'busy' | 'ready' | 'error';
  progress: string;
  error: string;
  truncated: boolean;
  /** L'analyse de ce texte est déjà payée : la reprendre ne coûte rien. */
  payee: boolean;
  /** Ce qui sera analysé : mots, pages payées, et si la fin du texte est laissée de côté. */
  mesure: { mots: number; pages: number; truncated: boolean };
  onAnalyse: () => void;
  noText: boolean;
}

export function GrammarPanel({ settings: g, onChange, status, progress, error, truncated, payee, mesure, onAnalyse, noText }: Props) {
  const prixLu = usePrix();
  const prix = prixLu?.illimite || !prixLu?.grammaire ? null : prixLu; // accès formation ou option gratuite : aucun prix à annoncer
  const cout = prix ? prix.grammaire * mesure.pages : 0;
  const manque = !payee && prix?.reste != null && cout > prix.reste;
  const set = (patch: Partial<GrammarSettings>) => onChange({ ...g, ...patch });
  return (
    <div className={`panel module${g.enabled ? ' actif' : ''}`}>
      <div className="titre-ligne">
        <label className="check module-titre">
          <input type="checkbox" checked={g.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <span aria-hidden="true">🔤</span> Grammaire (nature et fonction){prix && ` : ${enCredits(prix, cout)}`}
        </label>
        <Aide titre="Grammaire">
          Affiche sous chaque mot sa nature (nom, verbe…) et, si vous le voulez, sa fonction (sujet, COD…). En mode « au clic », l’élève touche un mot pour voir son étiquette. Vérifiez l’analyse avant de la donner. C’est une option à part : elle n’est lancée, et ses crédits ne sont pris, que si vous cliquez sur « Analyser ».
        </Aide>
      </div>
      {g.enabled && (
        <div className="module-corps">
          <p className="beta" role="note">
            ⚠️ En cours de développement : il peut y avoir des erreurs. Vérifiez l’analyse avant de la donner aux élèves.
          </p>
          {(status === 'idle' || (status === 'error' && !payee)) && (
            <>
              {prix && (
                <p className="hint">
                  {enCredits(prix, prix.grammaire)} par page de {MOTS_PAR_PAGE} mots. Ici : {mesure.mots} mot{mesure.mots > 1 && 's'}, donc {enCredits(prix, cout)}.
                </p>
              )}
              {mesure.truncated && <p className="hint">Votre texte est long : seuls ses {MAX_WORDS} premiers mots seront analysés.</p>}
              {prix && manque && (
                <p className="error" role="alert">
                  Il vous reste {enCredits(prix, prix.reste!)} : ce n’est pas assez pour cette option.
                </p>
              )}
              <button type="button" className="primary" disabled={manque || noText} onClick={onAnalyse}>
                🔤 Analyser le texte{prix && ` (${enCredits(prix, cout)})`}
              </button>
            </>
          )}
          <div className="row wrap">
            <label className="check">
              <input type="checkbox" checked={g.nature} onChange={(e) => set({ nature: e.target.checked })} /> Nature (classe grammaticale)
            </label>
            <label className="check">
              <input type="checkbox" checked={g.fonction} onChange={(e) => set({ fonction: e.target.checked })} /> Fonction
            </label>
          </div>
          <fieldset className="radios">
            <legend>Afficher les étiquettes</legend>
            <label className="check">
              <input type="radio" name="gmode" checked={g.mode === 'tous'} onChange={() => set({ mode: 'tous' })} /> Sous tous les mots
            </label>
            <label className="check">
              <input type="radio" name="gmode" checked={g.mode === 'clic'} onChange={() => set({ mode: 'clic' })} /> Seulement sur les mots touchés
            </label>
          </fieldset>
          {g.mode === 'clic' && <p className="hint">Touchez un mot souligné en pointillés pour afficher ou masquer son étiquette.</p>}
          {g.nature && (
            <p className="legend">
              {LEGENDE.map(([n, c]) => (
                <span key={n} style={{ color: c }}>
                  {n}
                </span>
              ))}
            </p>
          )}
          {noText && <p className="hint">Cette fiche ne contient pas le texte du document : cochez « Garder le texte avant les questions ».</p>}
          {status === 'busy' && (
            <p className="progress status busy" role="status">
              Analyse en cours… {progress}
            </p>
          )}
          {status === 'error' && (
            <p className="error" role="alert">
              {error}{' '}
              {payee && (
                <button type="button" className="link" onClick={onAnalyse}>
                  Réessayer{prix && ' (déjà payé)'}
                </button>
              )}
            </p>
          )}
          {truncated && status === 'ready' && <p className="hint">Le texte est long : seul le début a été analysé.</p>}
        </div>
      )}
    </div>
  );
}
