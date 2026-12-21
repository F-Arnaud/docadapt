import { Aide } from './Aide';

/** Nombre de pages A4 de la fiche, tel que la découpe en feuilles (FeuillesA4) l'a trouvé. */
export function PageCounter({ pages }: { pages: number }) {
  return (
    <>
      <span className={`compteur-a4${pages > 2 ? ' long' : ''}`} role="status" aria-live="polite">
        <svg viewBox="0 0 16 20" aria-hidden="true">
          <path d="M1 1h10l4 4v14H1z" fill="#fff" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M11 1v4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
        <strong>{pages}</strong> page{pages > 1 ? 's' : ''} A4
      </span>
      <Aide titre="Nombre de pages A4">
        La fiche est découpée en pages A4 comme elle sortira de l’imprimante : une phrase, une question et ses réponses ne sont pas coupées entre deux pages. Pour gagner de la place, réduisez la taille du texte, l’interlignage ou le nombre de questions dans « Présentation et mise en forme ».
      </Aide>
    </>
  );
}
