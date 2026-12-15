import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Les bulles d'aide sont-elles affichées ? (bouton « Aide » de la barre du haut, mémorisé sur l'appareil) */
export const AideVisible = createContext(true);

/**
 * Bulle d'aide « ? » (même principe que PictoEduc) : s'ouvre au clic ou au clavier,
 * se ferme avec Échap, en cliquant ailleurs ou en recliquant sur « ? ».
 */
export function Aide({ children, titre = 'Aide' }: { children: ReactNode; titre?: string }) {
  const visible = useContext(AideVisible);
  const [ouvert, setOuvert] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const zone = useRef<HTMLSpanElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const clic = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) setOuvert(false);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOuvert(false);
        bouton.current?.focus();
      }
    };
    // La bulle est placée sous le « ? », sans être coupée par un panneau qui défile.
    const placer = () => {
      const r = bouton.current?.getBoundingClientRect();
      if (!r) return;
      const largeur = Math.min(352, window.innerWidth - 24);
      setPos({ top: r.bottom + 8, left: Math.max(12, Math.min(r.left - 8, window.innerWidth - largeur - 12)) });
    };
    placer();
    window.addEventListener('scroll', placer, true);
    window.addEventListener('resize', placer);
    document.addEventListener('pointerdown', clic);
    document.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('scroll', placer, true);
      window.removeEventListener('resize', placer);
      document.removeEventListener('pointerdown', clic);
      document.removeEventListener('keydown', touche);
    };
  }, [ouvert]);

  if (!visible) return null;

  return (
    <span className="aide-bulle" ref={zone}>
      <button
        ref={bouton}
        type="button"
        className="aide-bouton"
        aria-expanded={ouvert}
        aria-controls={id}
        aria-label={`${titre} : afficher l’aide`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOuvert((o) => !o);
        }}
      >
        ?
      </button>
      <span id={id} role="status" className="aide-texte" hidden={!ouvert} style={pos ? { top: pos.top, left: pos.left } : undefined}>
        {ouvert && children}
      </span>
    </span>
  );
}
