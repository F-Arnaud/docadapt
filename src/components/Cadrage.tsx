import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Aide } from './Aide';
import { borne, cadreParDefaut, reperePage, redresser, tourner, toutLImage, type Coins } from '../lib/photo';

interface Props {
  photo: HTMLCanvasElement;
  /** La page redressée, en JPEG (data URL), prête à être lue. */
  onLire: (dataUrl: string) => void;
  onAutrePhoto: () => void;
  occupe: boolean;
}

const NOMS_COINS = ['haut gauche', 'haut droit', 'bas droit', 'bas gauche'];

/** Cadrage de la photo : quatre coins orange à placer sur les bords de la feuille (comme Scan Manuscrit). */
export function Cadrage({ photo, onLire, onAutrePhoto, occupe }: Props) {
  const [depart] = useState(() => reperePage(photo));
  const [source, setSource] = useState(photo);
  const [coins, setCoins] = useState<Coins>(() => depart ?? cadreParDefaut(photo));
  const [info, setInfo] = useState(
    depart ? 'La feuille a été repérée. Déplacez les coins orange si besoin.' : 'Bords de la feuille non repérés : placez les coins orange sur les bords.',
  );
  const [lisibilite, setLisibilite] = useState(true);
  const toile = useRef<HTMLCanvasElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }[]>([]);

  // Dessin : photo, extérieur de la page assombri, contour orange.
  useEffect(() => {
    const t = toile.current;
    if (!t) return;
    const k = Math.min(1, 1400 / Math.max(source.width, source.height));
    if (t.width !== Math.round(source.width * k)) t.width = Math.round(source.width * k);
    if (t.height !== Math.round(source.height * k)) t.height = Math.round(source.height * k);
    const ctx = t.getContext('2d')!;
    ctx.drawImage(source, 0, 0, t.width, t.height);
    const p = coins.map(([x, y]) => [x * k, y * k] as const);
    ctx.save();
    ctx.fillStyle = 'rgba(20,12,35,.55)';
    ctx.beginPath();
    ctx.rect(0, 0, t.width, t.height);
    ctx.moveTo(...p[0]);
    p.slice(1).forEach((q) => ctx.lineTo(...q));
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.strokeStyle = '#f0802d';
    ctx.lineWidth = Math.max(2, t.width / 300);
    ctx.beginPath();
    ctx.moveTo(...p[0]);
    p.slice(1).forEach((q) => ctx.lineTo(...q));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }, [source, coins]);

  // Position des poignées sur la photo affichée.
  const placer = useCallback(() => {
    const t = toile.current, z = zone.current;
    if (!t || !z) return;
    const r = t.getBoundingClientRect(), rz = z.getBoundingClientRect(), k = r.width / source.width;
    setPos(coins.map(([x, y]) => ({ left: r.left - rz.left + x * k, top: r.top - rz.top + y * k })));
  }, [coins, source]);
  useLayoutEffect(() => {
    placer();
    const ro = new ResizeObserver(placer);
    if (toile.current) ro.observe(toile.current);
    return () => ro.disconnect();
  }, [placer]);

  const bouger = (i: number, x: number, y: number) =>
    setCoins((c) => {
      const n = [...c] as Coins;
      n[i] = [borne(x, 0, source.width), borne(y, 0, source.height)];
      return n;
    });

  const glisser = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const b = e.currentTarget;
    b.setPointerCapture(e.pointerId);
    b.focus();
    const deplacer = (ev: PointerEvent) => {
      const r = toile.current!.getBoundingClientRect(), k = source.width / r.width;
      bouger(i, (ev.clientX - r.left) * k, (ev.clientY - r.top) * k);
    };
    const fin = () => {
      b.removeEventListener('pointermove', deplacer);
      b.removeEventListener('pointerup', fin);
      b.removeEventListener('pointercancel', fin);
    };
    b.addEventListener('pointermove', deplacer);
    b.addEventListener('pointerup', fin);
    b.addEventListener('pointercancel', fin);
  };

  const clavier = (i: number) => (e: React.KeyboardEvent) => {
    const pas = ((e.shiftKey ? 40 : 6) * source.width) / toile.current!.getBoundingClientRect().width;
    const d = ({ ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    bouger(i, coins[i][0] + d[0], coins[i][1] + d[1]);
  };

  return (
    <div className="cadrage">
      <h3 className="titre-ligne">
        Le cadrage de la page
        <Aide titre="Le cadrage">
          Les quatre coins orange doivent suivre les bords de la feuille. Glissez-les au doigt ou à la souris, ou choisissez-en un avec Tab et déplacez-le avec les flèches. « Améliorer la lisibilité » éclaircit le fond et fonce l’écriture.
        </Aide>
      </h3>
      <p className="hint" role="status">{info}</p>
      <div className="zone-cadrage" ref={zone}>
        <canvas ref={toile} aria-label="Photo de la page avec les quatre coins du cadrage" />
        {pos.map((p, i) => (
          <button
            key={i}
            type="button"
            className="poignee"
            style={{ left: p.left, top: p.top }}
            aria-label={`Coin ${NOMS_COINS[i]} de la page. Flèches pour le déplacer.`}
            onPointerDown={glisser(i)}
            onKeyDown={clavier(i)}
          />
        ))}
      </div>
      <div className="row wrap barre-cadrage">
        <button
          type="button"
          onClick={() => {
            const r = tourner(source, coins);
            setSource(r.source);
            setCoins(r.coins);
          }}
        >
          ↻ Tourner
        </button>
        <button
          type="button"
          onClick={() => {
            setCoins(toutLImage(source));
            setInfo('Toute l’image est gardée. Déplacez les coins orange si besoin.');
          }}
        >
          Toute l’image
        </button>
        <label className="check">
          <input type="checkbox" checked={lisibilite} onChange={(e) => setLisibilite(e.target.checked)} /> Améliorer la lisibilité
        </label>
        <span className="grow" />
        <button type="button" onClick={onAutrePhoto} disabled={occupe}>
          Autre photo
        </button>
        <button type="button" className="primary" disabled={occupe} onClick={() => onLire(redresser(source, coins, lisibilite).toDataURL('image/jpeg', 0.85))}>
          Lire le texte →
        </button>
      </div>
    </div>
  );
}
