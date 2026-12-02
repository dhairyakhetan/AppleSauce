import { useMemo } from 'react';

/** A few seconds of confetti over the page, for a milestone. Nothing for people who ask for less motion. */
const COLORS = ['#F59E0B', '#EF4444', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899'];

export function Confetti({ pieces = 44 }: { pieces?: number }) {
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bits = useMemo(() => Array.from({ length: pieces }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.6, fall: 2.2 + Math.random() * 1.6, drift: (Math.random() - 0.5) * 160,
    spin: 360 + Math.random() * 540, size: 6 + Math.random() * 6, color: COLORS[i % COLORS.length], round: i % 3 === 0,
  })), [pieces]);
  if (calm) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[80] overflow-hidden" aria-hidden data-testid="confetti">
      <style>{'@keyframes games-confetti{0%{transform:translate3d(0,-10vh,0) rotate(0);opacity:1}85%{opacity:1}100%{transform:translate3d(var(--dx),105vh,0) rotate(var(--spin));opacity:0}}'}</style>
      {bits.map((b, i) => (
        <span key={i} className="absolute top-0 block"
          style={{ left: `${b.left}%`, width: b.size, height: b.round ? b.size : b.size * 1.6, background: b.color, borderRadius: b.round ? '50%' : 2,
            animation: `games-confetti ${b.fall}s ${b.delay}s ease-in forwards`, ['--dx' as string]: `${b.drift}px`, ['--spin' as string]: `${b.spin}deg` }} />
      ))}
    </div>
  );
}
