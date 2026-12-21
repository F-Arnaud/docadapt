import { useEffect, useLayoutEffect, useRef, useState, type DependencyList, type ReactNode } from 'react';

// Fiche montrée en feuilles A4, comme elle sortira de l'imprimante (même principe qu'ExoEduc).
// Page imprimée : 210 × 297 mm, marges de 15 mm (voir @page dans styles.css), donc 180 × 267 mm utiles.
const MM = 96 / 25.4;
const PAGE = 297 * MM;
const ECART = 8 * MM;
const MARGE = 15 * MM;
const UTILE = PAGE - 2 * MARGE;
const PAS = PAGE + ECART;

/** Bloc qui ne doit pas rester seul en bas de page : il part avec le bloc qui le suit. */
function lieAuSuivant(avant: HTMLElement, apres: HTMLElement): boolean {
  if (avant.matches('h1, h2, .item, .corrige-tag')) return true;
  // Les propositions d'une même question et ses lignes de réponse restent ensemble.
  return avant.matches('.choice, .answer-lines') && apres.matches('.choice, .answer-lines');
}

/**
 * Découpe la fiche en pages : un bloc (paragraphe, question, titre…) qui passerait d'une page à l'autre
 * est poussé en haut de la page suivante, avec ce qui doit l'accompagner. Renvoie le nombre de pages.
 */
function paginer(fiche: HTMLElement): number {
  const blocs = Array.from(fiche.children as HTMLCollectionOf<HTMLElement>);
  for (const b of blocs) {
    b.removeAttribute('data-pousse');
    b.style.removeProperty('--pousse');
  }
  const origine = () => fiche.getBoundingClientRect().top;
  const haut = (el: HTMLElement) => el.getBoundingClientRect().top - origine();
  const pousser = (el: HTMLElement, y: number) => {
    const h = haut(el);
    if (y <= h + 0.5) return;
    const mt = parseFloat(getComputedStyle(el).marginTop) || 0;
    let valeur = mt + (y - h);
    el.setAttribute('data-pousse', '');
    el.style.setProperty('--pousse', `${valeur}px`);
    // Les marges qui fusionnaient ne fusionnent plus : on corrige une fois d'après la position réelle.
    const reste = y - haut(el);
    if (Math.abs(reste) > 0.5) {
      valeur += reste;
      el.style.setProperty('--pousse', `${valeur}px`);
    }
  };

  let bas = 0;
  blocs.forEach((el, n) => {
    let r = el.getBoundingClientRect();
    if (!r.height) return;
    const h = r.top - origine();
    const page = Math.floor(h / PAS);
    const finPage = page * PAS + PAGE - MARGE;
    let cible = -1;
    if (h >= finPage - 1) cible = page + 1;
    else if (r.bottom - origine() > finPage + 0.5 && r.height <= UTILE) cible = page + 1;
    if (cible >= 0) {
      const y = cible * PAS + MARGE;
      let premier = n;
      let hauteur = r.height;
      while (premier > 0 && n - premier < 12 && lieAuSuivant(blocs[premier - 1], blocs[premier])) {
        const avant = blocs[premier - 1];
        const hAvant = haut(avant);
        if (Math.floor(hAvant / PAS) !== page || hAvant <= page * PAS + MARGE + 1) break;
        hauteur = r.bottom - origine() - hAvant;
        if (hauteur > UTILE) break;
        premier--;
      }
      pousser(blocs[premier], y);
      if (premier !== n) {
        // Le bloc a suivi ce qui le précède : tient-il encore sur la page ?
        r = el.getBoundingClientRect();
        if (r.bottom - origine() > cible * PAS + PAGE - MARGE + 0.5 && r.height <= UTILE) pousser(el, (cible + 1) * PAS + MARGE);
      }
      r = el.getBoundingClientRect();
    }
    bas = Math.max(bas, r.bottom - origine());
  });
  return Math.max(1, Math.floor((bas + MARGE - 1) / PAS) + 1);
}

interface Props {
  children: ReactNode;
  /** Ce qui change la hauteur de la fiche : elle est redécoupée à chaque changement. */
  deps: DependencyList;
  onPages?: (n: number) => void;
}

export function FeuillesA4({ children, deps, onPages }: Props) {
  const cadre = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  useEffect(() => onPages?.(pages), [pages, onPages]);

  // Réduit les feuilles quand l'écran est plus étroit qu'une page A4.
  const ajusterZoom = () => {
    const c = cadre.current;
    const z = zone.current;
    if (!c || !z) return;
    const voulu = 210 * MM + 2 * ECART;
    const largeur = c.clientWidth;
    z.style.zoom = String(largeur && largeur < voulu ? largeur / voulu : 1);
  };

  useLayoutEffect(() => {
    const z = zone.current;
    const fiche = z?.querySelector<HTMLElement>('.sheet');
    if (!z || !fiche) return;
    let fini = false;
    const decouper = () => {
      if (fini) return;
      z.style.zoom = '1';
      const n = paginer(fiche);
      z.style.setProperty('--hauteur', `${n * PAS - ECART}px`);
      setPages(n);
      ajusterZoom();
    };
    decouper();
    document.fonts?.ready.then(decouper).catch(() => {});
    return () => {
      fini = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    const c = cadre.current;
    if (!c) return;
    const ro = new ResizeObserver(ajusterZoom);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="feuilles-cadre" ref={cadre}>
      <div className="feuilles" ref={zone}>
        <div className="feuilles-fond" aria-hidden="true">
          {Array.from({ length: pages }, (_, k) => (
            <div key={k} className="feuille" style={{ top: `${k * PAS}px` }}>
              <span className="feuille-num">
                Page {k + 1} / {pages}
              </span>
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}
