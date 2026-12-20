import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { btn } from './helpers';
import './games.css';

/*
 * A first-visit tour, the way /checker's walkthrough works: it points at the REAL buttons (found by `data-tour`) one at
 * a time and says what each does. A transparent shield covers the page while it is open, so a tap meant for "Next" can
 * never land on the button being explained (an Approve all, say). Steps whose button is not on screen are left out
 * rather than pointing at nothing. Escape or "Skip the tour" closes it.
 */

export interface TourStep {
  /** Matches `data-tour="..."` on the real element. */
  target: string;
  title: string;
  body: string;
}

const GAP = 12;
const PAD = 6;
const find = (step: TourStep) => document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);

export function Tour({ steps: all, label, onClose }: { steps: TourStep[]; label: string; onClose: () => void }) {
  const [steps] = useState(() => all.filter((s) => find(s) !== null));
  const [i, setI] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [cardH, setCardH] = useState(180);
  const card = useRef<HTMLDivElement>(null);
  /** The card glides with the ring from step to step, once it has opened where it first is (not from where it was measured first). */
  const [glide, setGlide] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setGlide(true), 350); return () => window.clearTimeout(t); }, []);
  const next = useRef<HTMLButtonElement>(null);
  const step = steps[i];
  const last = i === steps.length - 1;

  const measure = useCallback(() => {
    const el = step ? find(step) : null;
    if (!el) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step]);

  useEffect(() => {
    if (!step) return;
    const el = find(step);
    el?.scrollIntoView({ block: 'center', behavior: 'auto' });
    measure();
    const raf = requestAnimationFrame(measure);
    const later = window.setTimeout(measure, 80);
    next.current?.focus({ preventScroll: true });
    return () => { cancelAnimationFrame(raf); window.clearTimeout(later); };
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [measure]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab') return;
      // keep Tab inside the card, so Enter can never press the button underneath
      const items = Array.from(card.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
      if (!items.length) return;
      const active = document.activeElement;
      if (!active || !card.current?.contains(active)) { e.preventDefault(); items[0].focus(); }
      else if (e.shiftKey && active === items[0]) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && active === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useLayoutEffect(() => {
    const h = card.current?.offsetHeight;
    if (h && h !== cardH) setCardH(h);
  }, [i, box, cardH]);

  useEffect(() => { if (!steps.length) onClose(); }, [steps.length, onClose]);
  if (!step) return null;

  // clientWidth, not innerWidth: innerWidth includes the scrollbar
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const cardW = Math.min(vw - 2 * GAP, 352);
  let top = vh - cardH - GAP;
  let left = Math.max(GAP, (vw - cardW) / 2);
  if (box) {
    const need = cardH + 2 * GAP;
    const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
    left = clamp(box.left + box.width / 2 - cardW / 2, GAP, vw - cardW - GAP);
    const below = vh - (box.top + box.height + PAD);
    const above = box.top - PAD;
    if (below >= need) top = box.top + box.height + PAD + GAP;
    else if (above >= need) top = box.top - PAD - GAP - cardH;
    else top = box.top + box.height / 2 < vh / 2 ? vh - cardH - GAP : GAP;
  }

  return (
    <>
      <div className="fixed inset-0 z-[60]" aria-hidden="true" />
      {box ? (
        <div aria-hidden="true" className="pointer-events-none fixed z-[61] rounded-2xl ring-2 ring-white transition-[top,left,width,height] duration-200 ease-out motion-reduce:transition-none"
          style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + 2 * PAD, height: box.height + 2 * PAD, boxShadow: '0 0 0 9999px rgba(15, 15, 20, 0.55)' }} />
      ) : <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[61] bg-black/55" />}
      <div ref={card} role="dialog" aria-modal="true" aria-label={label} className={cn('games-pop-here overlay-enter-modal fixed z-[62] rounded-2xl bg-card p-4 shadow-modal', glide && 'transition-[top,left] duration-200 ease-out motion-reduce:transition-none')} style={{ top, left, width: cardW }}>
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-[12px] font-semibold tabular-nums text-warm-meta">Step {i + 1} of {steps.length}</p>
          <button type="button" onClick={onClose} className="tap-44 rounded-full px-3 py-1 text-[13px] font-semibold text-warm-secondary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">Skip the tour</button>
        </div>
        <h2 className="text-balance text-[16px] font-semibold text-foreground">{step.title}</h2>
        <p className="mt-1 text-pretty text-[14px] leading-snug text-warm-secondary">{step.body}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} className={btn('card')}>Back</button>}
          <button ref={next} type="button" onClick={last ? onClose : () => setI(i + 1)} className={btn('brand')}>{last ? 'Got it' : 'Next'}</button>
        </div>
      </div>
    </>
  );
}

/** What each button on Approve questions does, in the order a reviewer meets them. */
export const APPROVE_TOUR: TourStep[] = [
  { target: 'get', title: 'Get questions', body: 'Press this to be given a few batches to check. They match your board and grade, and nobody else is given the same batch. It comes back when you have decided every question you were given.' },
  { target: 'details', title: 'Details', body: 'Your board, your grade and the subjects you like first. Change them here any time. They are kept on this device.' },
  { target: 'tabs', title: 'Waiting, Approved, Rejected', body: 'Waiting is what you still have to check. Approved and Rejected are the questions you decided yourself.' },
  { target: 'batch', title: 'A batch', body: 'One chapter\'s questions, sent together. The line under it fills up as you decide them. Copy batch and Skip batch are under the ⋯ button.' },
  { target: 'all', title: 'Approve all, Reject all', body: 'Decide the whole batch at once. If some questions have a note to check, it asks first. You can undo for a few seconds.' },
  { target: 'row', title: 'One question at a time', body: 'Approve puts this question in the games. Reject asks you why, and the reason stays with the question in the Rejected tab.' },
  { target: 'time', title: 'Keep it open', body: 'Your batches are yours while this page is open and you are working. Close it or leave for a while and they go back, and you press Get questions again.' },
];
