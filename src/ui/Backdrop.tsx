import { useEffect, useRef, type CSSProperties } from 'react';
import { ACT_THEMES, ditherDisc, ditherGradient, type ActNumber } from '../theme';

/** Screen pixels per backdrop pixel. */
const SCALE = 4;

function shade(hex: string, f: number): string {
  return `#${hex
    .slice(1)
    .match(/../g)!
    .map((h) => Math.min(255, Math.round(parseInt(h, 16) * f)).toString(16).padStart(2, '0'))
    .join('')}`;
}

function paint(canvas: HTMLCanvasElement, act: ActNumber) {
  const theme = ACT_THEMES[act];
  const w = Math.ceil(window.innerWidth / SCALE);
  const h = Math.ceil(window.innerHeight / SCALE);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  // Sky: dithered bands.
  const rows = ditherGradient(w, h, theme.sky);
  for (let y = 0; y < h; y++) {
    const row = rows[y]!;
    let x = 0;
    while (x < w) {
      const i = row[x]!;
      let run = 1;
      while (x + run < w && row[x + run] === i) run++;
      ctx.fillStyle = theme.sky[i]!;
      ctx.fillRect(x, y, run, 1);
      x += run;
    }
  }
  // Sun or moon, with a dithered halo.
  const gx = Math.round(theme.glow.x * w);
  const gy = theme.glow.y;
  ctx.fillStyle = theme.glow.color;
  for (const [x, y] of ditherDisc(gx, gy, theme.glow.r * 2.2, theme.glow.r * 2.2, 0.55)) ctx.fillRect(x, y, 1, 1);
  for (const [x, y] of ditherDisc(gx, gy, theme.glow.r * 0.55, theme.glow.r * 0.55, 6)) ctx.fillRect(x, y, 1, 1);
  // Two layers of stepped hills along the bottom, darker in front.
  const base = theme.sky[theme.sky.length - 1]!;
  const layers = [
    { color: shade(base, 0.82), height: 0.16, freq: 0.045, amp: 5, phase: act * 1.7 },
    { color: shade(base, 0.62), height: 0.09, freq: 0.07, amp: 4, phase: act * 2.9 + 1 },
  ];
  for (const l of layers) {
    ctx.fillStyle = l.color;
    for (let x = 0; x < w; x++) {
      const top = Math.round(h * (1 - l.height) + Math.sin(x * l.freq + l.phase) * l.amp + Math.sin(x * l.freq * 2.3 + l.phase) * (l.amp / 2));
      ctx.fillRect(x, top, 1, h - top);
    }
  }
}

/** Deterministic pseudo-random in [0, 1) for particle placement (no state, no Math.random). */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const PARTICLES: Record<ActNumber, { count: number; className: string; colors: string[] }> = {
  1: { count: 12, className: 'leaf', colors: ['#e9793a', '#c9452f', '#f2b04c'] },
  2: { count: 14, className: 'firefly', colors: ['#f4f19a', '#c9f08a'] },
  3: { count: 26, className: 'star', colors: ['#ffffff', '#ffe9b0', '#cfe0ff'] },
};

/**
 * The act's scene behind the screen: a dithered sky with its sun or moon, hills, light ambient
 * particles, and an optional boss tint. Fixed behind everything; purely decorative.
 */
export function Backdrop({ act, tint }: { act: ActNumber; tint?: string | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    paint(canvas, act);
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => paint(canvas, act));
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame);
    };
  }, [act]);
  const p = PARTICLES[act];
  return (
    <div className={`backdrop act-${act}`} aria-hidden="true">
      <canvas ref={ref} />
      {tint && <div className="backdrop-tint" style={{ background: tint }} />}
      <div className="ambient">
        {Array.from({ length: p.count }, (_, i) => (
          <span
            key={i}
            className={p.className}
            style={
              {
                left: `${hash(i + act * 31) * 100}%`,
                top: `${(p.className === 'star' ? hash(i * 7 + 3) * 55 : hash(i * 7 + 3) * 100).toFixed(1)}%`,
                background: p.colors[i % p.colors.length],
                animationDelay: `${(-hash(i * 13 + 5) * 12).toFixed(2)}s`,
                animationDuration: `${(8 + hash(i * 17 + 1) * 8).toFixed(2)}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
}
