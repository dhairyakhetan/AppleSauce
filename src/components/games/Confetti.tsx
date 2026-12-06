import { useMemo } from 'react';

/** A burst of confetti for a milestone: it is thrown up and out from the middle of the screen, where the dialog opens, and falls
 * away under gravity. Nothing for people who ask for less motion. */
const COLORS = ['#F59E0B', '#EF4444', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899'];

export function Confetti({ pieces = 56 }: { pieces?: number }) {
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bits = useMemo(() => Array.from({ length: pieces }, (_, i) => ({
    dx: (Math.random() * 2 - 1) * (120 + Math.random() * 260), up: -(140 + Math.random() * 240), delay: Math.random() * 0.12,
    fall: 2.4 + Math.random() * 1.2, spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540),
    size: 6 + Math.random() * 6, color: COLORS[i % COLORS.length], round: i % 3 === 0,
  })), [pieces]);
  if (calm) return null;
  // rises fast and slows at the top (ease-out), then falls faster and faster (ease-in): a throw, not a rain
  const keys = '@keyframes games-confetti{'
    + '0%{transform:translate3d(0,0,0) rotate(0) scale(.4);opacity:1;animation-timing-function:cubic-bezier(.2,.8,.3,1)}'
    + '30%{transform:translate3d(calc(var(--dx)*.6),var(--up),0) rotate(calc(var(--spin)*.35)) scale(1);animation-timing-function:cubic-bezier(.5,0,.9,.6)}'
    + '85%{opacity:1}100%{transform:translate3d(var(--dx),75vh,0) rotate(var(--spin)) scale(1);opacity:0}}';
  return (
    <div className="pointer-events-none fixed inset-0 z-[80] overflow-hidden" aria-hidden data-testid="confetti">
      <style>{keys}</style>
      {bits.map((b, i) => (
        <span key={i} className="absolute left-1/2 top-[42%] block will-change-transform"
          style={{ width: b.size, height: b.round ? b.size : b.size * 1.6, background: b.color, borderRadius: b.round ? '50%' : 2,
            animation: `games-confetti ${b.fall}s ${b.delay}s both`, ['--dx' as string]: `${b.dx}px`, ['--up' as string]: `${b.up}px`, ['--spin' as string]: `${b.spin}deg` }} />
      ))}
    </div>
  );
}
