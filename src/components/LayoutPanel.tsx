import type { ReactNode } from 'react';
import { Aide } from './Aide';
import { DEFAULT_LAYOUT, FONTS, type Layout } from '../lib/sheet';

interface Props {
  layout: Layout;
  onChange: (l: Layout) => void;
  open?: boolean;
  /** Réglages de présentation du texte, affichés en premier. */
  children?: ReactNode;
}

function Slider(p: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>
        {p.label} : <strong>{p.unit === '%' ? Math.round(p.value * 100) + ' %' : `${p.value}${p.unit ?? ''}`}</strong>
      </span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
    </label>
  );
}

export function LayoutPanel({ layout, onChange, open, children }: Props) {
  const set = (patch: Partial<Layout>) => onChange({ ...layout, ...patch });
  return (
    <details className="panel" open={open}>
      <summary>
        <span aria-hidden="true">🎨</span> Présentation et mise en forme{' '}
        <Aide titre="Présentation et mise en forme">
          Une phrase par ligne, des numéros ou deux couleurs aèrent le texte. Réglez aussi la police, la taille et les espacements pour faciliter la lecture : le compteur de pages A4 se met à jour. Les polices Lexend et OpenDyslexic aident souvent les élèves dyslexiques. Vos réglages sont gardés sur cet appareil.
        </Aide>
      </summary>
      {children}
      <label className="field">
        <span>Police</span>
        <select value={layout.font} onChange={(e) => set({ font: e.target.value })}>
          {FONTS.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>
              {f}
            </option>
          ))}
        </select>
      </label>
      <Slider label="Taille" value={layout.size} min={10} max={24} step={1} unit=" pt" onChange={(size) => set({ size })} />
      <Slider label="Interlignage" value={layout.lineHeight} min={1} max={3} step={0.1} onChange={(lineHeight) => set({ lineHeight })} />
      <Slider label="Espace entre les lettres" value={layout.letterSpacing} min={0} max={0.3} step={0.01} unit=" em" onChange={(letterSpacing) => set({ letterSpacing })} />
      <Slider label="Espace entre les mots" value={layout.wordSpacing} min={0} max={1} step={0.05} unit=" em" onChange={(wordSpacing) => set({ wordSpacing })} />
      <Slider label="Espace entre les paragraphes" value={layout.paragraphSpacing} min={0} max={2.5} step={0.1} unit=" em" onChange={(paragraphSpacing) => set({ paragraphSpacing })} />
      <button type="button" className="link" onClick={() => onChange(DEFAULT_LAYOUT)}>
        Revenir aux réglages conseillés
      </button>
    </details>
  );
}
