import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GrammarView } from '../lib/grammar';
import type { Layout, Sheet } from '../lib/sheet';
import { Aide } from './Aide';
import { SheetView } from './SheetView';

// Page A4 imprimée : 210 × 297 mm, marges de 15 mm (voir @page dans styles.css).
const LARGEUR_UTILE_MM = 210 - 2 * 15;
const HAUTEUR_UTILE_MM = 297 - 2 * 15;

interface Props {
  sheet: Sheet;
  layout: Layout;
  answers: boolean;
  grammar?: GrammarView;
  /** Prévenu à chaque changement du nombre de pages. */
  onPages?: (n: number) => void;
}

/**
 * Compteur de pages A4 : la fiche est mise en page, invisible, à la largeur d'une page imprimée,
 * puis sa hauteur est divisée par la hauteur utile d'une page.
 */
export function PageCounter({ sheet, layout, answers, grammar, onPages }: Props) {
  const mesure = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  useEffect(() => onPages?.(pages), [pages, onPages]);

  useLayoutEffect(() => {
    const el = mesure.current;
    if (!el) return;
    const calculer = () => {
      const mm = el.getBoundingClientRect().width / LARGEUR_UTILE_MM;
      if (!mm) return;
      setPages(Math.max(1, Math.ceil((el.scrollHeight - 1) / (HAUTEUR_UTILE_MM * mm))));
    };
    calculer();
    const ro = new ResizeObserver(calculer);
    ro.observe(el);
    document.fonts?.ready.then(calculer).catch(() => {});
    return () => ro.disconnect();
  }, [sheet, layout, answers, grammar]);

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
        Le nombre de pages que la fiche prendra une fois imprimée en A4. Pour gagner de la place, réduisez la taille du texte, l’interlignage ou le nombre de questions dans « Présentation et mise en forme ».
      </Aide>
      <div className="mesure-a4" ref={mesure} aria-hidden="true" inert>
        <SheetView sheet={sheet} layout={layout} answers={answers} grammar={grammar} />
      </div>
    </>
  );
}
