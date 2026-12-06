import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';

/**
 * The app's small animations, drawn with inline SVG and moved by the keyframes in styles.css.
 * Every one of them stops under "reduce motion"; the progress still shows, without moving.
 */

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** A slope that is also the progress bar: the skier is as far down it as the searches are done. */
export function SkiProgress({ share }: { share: number }) {
  const p = Math.min(1, Math.max(0, share));
  return (
    <div className="ski-run" style={{ '--p': p } as Vars} aria-hidden="true">
      <svg className="ski-track" viewBox="0 0 100 48" preserveAspectRatio="none">
        <path d="M0 26 L100 44 L100 48 L0 48 Z" fill="var(--line-soft)" />
        <path d="M0 26 L100 44" stroke="var(--field)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path className="ski-done" d="M0 26 L100 44" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="ski-flag" width="14" height="22" viewBox="0 0 14 22">
        <path d="M2 2 V21" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M2.8 2.5 L12 5.5 L2.8 8.5 Z" fill="#F29A6B" />
      </svg>
      <div className="ski-carrier">
        <span className="ski-puffs"><i /><i /><i /></span>
        <svg className="skier" width="28" height="28" viewBox="0 0 28 28">
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 24.5 H22.5 Q25 24.5 25.6 22.4" stroke="var(--ink)" strokeWidth="1.8" />
            <path d="M18.6 13.4 L8.4 22.6" stroke="var(--muted)" strokeWidth="1" />
            <path d="M12.6 15.6 L16.4 18.6 L14.2 23.4" stroke="var(--night-2)" strokeWidth="2.4" />
            <path d="M15.6 9.4 L12.6 15.6" stroke="#E07A45" strokeWidth="3.6" />
            <path d="M15 10.6 L18.6 13.4" stroke="#E07A45" strokeWidth="2" />
            <path d="M15.4 8.6 Q12.4 8.4 10.6 10" stroke="var(--primary)" strokeWidth="1.6" />
          </g>
          <circle cx="17" cy="6.4" r="2.6" fill="var(--ink)" />
        </svg>
      </div>
    </div>
  );
}

/** A chair travelling up a cable, for short waits. */
export function LiftLoader({ text }: { text: string }) {
  return (
    <div className="lift-load" role="status">
      <svg width="120" height="44" viewBox="0 0 120 44" aria-hidden="true">
        <path d="M0 16 L120 4" stroke="var(--field-strong)" strokeWidth="1.5" strokeLinecap="round" />
        <g className="lift-chair">
          <g className="lift-swing" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="0" cy="0" r="2" fill="var(--primary)" />
            <path d="M0 0 V8 Q0 10 -2 10 H-7 V23 H8 L10 29 H14" />
            <path d="M-4.5 13 V19.5 M-4 20.5 H6.5" stroke="#F29A6B" strokeWidth="2.6" />
          </g>
        </g>
      </svg>
      <span>{text}</span>
    </div>
  );
}

/** A few slow snowflakes, placed over a picture; they take no taps. */
const FLAKES: readonly (readonly [x: number, size: number, secs: number, delay: number])[] = [
  [6, 4, 11, -2], [15, 3, 14, -9], [24, 5, 12, -5], [33, 3, 16, -12], [42, 4, 13, -1],
  [51, 3, 15, -7], [60, 5, 11, -10], [69, 3, 14, -3], [78, 4, 12, -8], [87, 3, 16, -6], [95, 4, 13, -11],
];
export function Snowfall() {
  return (
    <span className="snowfall" aria-hidden="true">
      {FLAKES.map(([x, s, d, t], i) => <i key={i} style={{ '--x': `${x}%`, '--s': `${s}px`, '--d': `${d}s`, '--t': `${t}s` } as Vars} />)}
    </span>
  );
}

/** A short burst of snow from the top of the screen, played once, then gone. */
const BURST = Array.from({ length: 22 }, (_, i) => ({
  x: ((i * 37) % 100) - 50,
  drift: ((i * 53) % 60) - 30,
  fall: 46 + ((i * 29) % 40),
  size: 6 + (i % 4) * 2,
  delay: (i % 6) * 70,
}));
export function SnowBurst() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 2600);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <div className="burst" aria-hidden="true">
      {BURST.map((f, i) => (
        <i key={i} style={{ '--x': `${f.x}vw`, '--dx': `${f.drift}px`, '--y': `${f.fall}vh`, '--s': `${f.size}px`, '--t': `${f.delay}ms` } as Vars} />
      ))}
    </div>
  );
}

/** True from the moment the vote goes from open to closed while the page is showing; never on a later visit. */
export function useJustClosed(open: boolean): boolean {
  const was = useRef(open);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (was.current && !open) setClosed(true);
    if (open) setClosed(false);
    was.current = open;
  }, [open]);
  return closed;
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A quick press-and-settle on the tapped element. Runs outside React's class names, so a re-render can't cut it short. */
export function press(e: MouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (still() || typeof el.animate !== 'function') return;
  el.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(.88)', offset: 0.3 }, { transform: 'scale(1.05)', offset: 0.7 }, { transform: 'scale(1)' }],
    { duration: 320, easing: 'ease-out' },
  );
}

/**
 * Cards rise in only the first time their key is shown on this page, so a list that re-renders
 * while results arrive leaves the cards already there alone. Returns each new card's place in
 * its batch (for a light, capped stagger), or null for a card seen before.
 */
export function useArrivals() {
  const seen = useRef(new Set<string>());
  const batch: string[] = [];
  useEffect(() => {
    for (const k of batch) seen.current.add(k);
  });
  return (key: string): number | null => {
    if (seen.current.has(key)) return null;
    batch.push(key);
    return Math.min(batch.length - 1, 6);
  };
}
