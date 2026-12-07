/**
 * Шум матрицы камеры поверх всего кадра (фото и номера вместе) — живая картинка видеонаблюдения
 * всегда чуть «шевелится». Текстура одна на все кадры (SVG-шум), двигаем её скачками:
 * это дешевле, чем пересчитывать шум, и не мешает тем, кто просил меньше анимации.
 */
import { useEffect, useRef } from 'react';

const NOISE_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'>" +
  "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/>" +
  "<feColorMatrix values='1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1'/></filter>" +
  "<rect width='100%' height='100%' filter='url(#n)'/></svg>";
const NOISE_URL = `url("data:image/svg+xml,${encodeURIComponent(NOISE_SVG)}")`;

const JUMPS: readonly [number, number][] = [
  [0, 0],
  [-23, 17],
  [19, -29],
  [-31, -9],
  [11, 25],
];

const OPACITY = { day: 0.1, night: 0.22 } as const;

export function FilmGrain({ mode }: { mode: 'day' | 'night' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = element.animate(
      JUMPS.map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)`, easing: 'steps(1, end)' })),
      { duration: 400, iterations: Infinity },
    );
    return () => animation.cancel();
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute -inset-10 mix-blend-overlay"
      style={{ backgroundImage: NOISE_URL, opacity: OPACITY[mode] }}
    />
  );
}
