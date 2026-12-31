import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Row } from '@/lib/games/rows';
import { MEMORY_NOTE } from '@/lib/games/format';
import { EASE_SETTLE, GAME_NAMES, LINKISH, lessMotion, lineKind, type LineKind } from './helpers';

/* What the games pages share on screen: the grouped table of rows, loading, failure and empty states, and the icon that
   becomes a check mark. The plain helpers (button looks, dates, saving a file, "Undo") are in helpers.ts. */

/** An icon that turns into a check mark for a moment after the action worked, without changing the button's size. */
export function ActionIcon({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <span className="relative inline-grid size-4 place-items-center" aria-hidden>
      <span className={cn('col-start-1 row-start-1 transition-opacity duration-150', done && 'opacity-0')}>{children}</span>
      <span className={cn('col-start-1 row-start-1 transition-opacity duration-150', !done && 'opacity-0')}><Check /></span>
    </span>
  );
}

const LEVEL_NAMES: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** Other answers or wrong options, each its own small chip, so options that hold dots or spaces stay apart. */
function Options({ label, items, mark }: { label: string; items: string[]; mark: (text: string) => ReactNode }) {
  return (
    <span className="mt-1 flex flex-wrap items-baseline gap-1 text-[12px] font-normal">
      <span className="text-warm-meta">{label}:</span>
      {items.map((o, k) => <span key={k} className="max-w-full break-words rounded-md bg-foreground/[0.06] px-1.5 py-px text-warm-prose">{mark(o)}</span>)}
    </span>
  );
}

/** The rows as they will be stored, grouped under a heading for each chapter and topic. */
export function RowsTable<R extends Row>({ rows, keyOf = (_r, i) => i, extra, side, rowClass, games, problem, doubts, doubtsLabel = 'Please check', onClearDoubts, oneChapter = false, numberAll = false, stack = false, mark = (t: string) => t }: {
  rows: R[];
  /** A stable key per row, so rows that leave or arrive don't disturb the others. */
  keyOf?: (r: R, i: number) => string | number;
  /** Buttons or a note shown under a row (the HoD desk). */
  extra?: (r: R) => ReactNode;
  /** Buttons for a row: on a wide screen in a column on its right, on the question's line; narrower, under its notes. */
  side?: (r: R) => ReactNode;
  rowClass?: (r: R) => string;
  /** The games a row can go in (Write questions): the ones it is left out of show under it. */
  games?: (r: R, i: number) => string[];
  /** A row that needs fixing: marked red (or amber), and not sent. */
  problem?: (r: R, i: number) => 'error' | 'warn' | undefined;
  /** Things the page can't be sure are wrong, for the HoD to decide (`doubts` in format.ts), and what to call them. */
  doubts?: (r: R) => string[];
  doubtsLabel?: string;
  /** A cross on the notes that hides them (the HoD desk: until the page is opened again). */
  onClearDoubts?: (r: R) => void;
  /** The rows are one chapter, already named above them (Approve questions' chapter rows): no chapter heading. */
  oneChapter?: boolean;
  /** How a question's words are drawn: with what a search found highlighted (Approve questions' Approved and Rejected). */
  mark?: (text: string) => ReactNode;
  /** Number the rows 1, 2, 3... through the whole list (a batch on Approve questions), not from 1 in each topic. */
  numberAll?: boolean;
  /** A narrow column (Write questions' Check): the answer and its options go under the question, across the row, at every width. */
  stack?: boolean;
}) {
  // rows rise in as they are added: on the first render one after another, briefly; later only a new row
  const first = useRef(true);
  useEffect(() => { first.current = false; }, []);
  const delay = (n: number): CSSProperties | undefined => (first.current ? { animationDelay: `${Math.min(n, 6) * 40}ms` } : undefined);
  let shown = 0;
  const out: ReactNode[] = [];
  let chapter = '';
  let topic = '';
  rows.forEach((r, i) => {
    const ch = [r.chapter_id, r.board, r.class, r.subject, r.chapter_no, r.chapter].join('\u0000');
    if (ch !== chapter || i === 0) {
      chapter = ch;
      topic = '';
      if (oneChapter) { /* named above */ } else {
      const title = r.chapter || r.chapter_no !== null ? [r.chapter_no !== null && `Chapter ${r.chapter_no}`, r.chapter].filter(Boolean).join(': ') : 'No chapter';
      const meta = [r.board, r.class && `Class ${r.class}`, r.subject].filter(Boolean).join(' · ');
      out.push(
        <div className="animate-fade-slide-up flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-3 first:pt-0" style={delay(shown++)} key={`c${i}`}>
          <span className="text-[15px] font-semibold text-foreground">{title}</span>
          {meta && <span className="text-[12px] text-warm-meta">{meta}</span>}
        </div>,
      );
      }
    }
    const tp = `${r.topic_no}\u0000${r.topic}`;
    if (tp !== topic) {
      topic = tp;
      const has = r.topic || r.topic_no !== null;
      out.push(
        <div className="animate-fade-slide-up mt-1 border-b border-border pb-1 pt-2" style={delay(shown++)} key={`t${i}`}>
          <span className={cn('text-[12px] font-semibold', has ? 'text-warm-secondary' : 'text-warm-label')}>
            {has ? [r.topic_no !== null && `Topic ${r.topic_no}`, r.topic].filter(Boolean).join(': ') : 'No topic'}
          </span>
        </div>,
      );
    }
    const bad = problem?.(r, i);
    const plays = games?.(r, i);
    // only what it is left out of: a line under every question naming all five games says nothing
    const notIn = plays && Object.values(GAME_NAMES).filter((g) => !plays.includes(g));
    const unsure = bad ? [] : doubts?.(r) ?? [];
    const others = unsure.filter((u) => u !== MEMORY_NOTE);
    const clear = (
      <button type="button" aria-label={`Clear: ${doubtsLabel.toLowerCase()}`} title="Clear this note (it comes back when the page is opened again)"
        onClick={() => onClearDoubts?.(r)}
        className="tap-44 flex size-6 shrink-0 items-center justify-center rounded-full transition-colors duration-150 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <X className="size-3.5" aria-hidden />
      </button>
    );
    out.push(
      <div
        className={cn('animate-fade-slide-up grid grid-cols-[1.75rem_1fr] gap-x-2 gap-y-1 border-b border-border/70 py-2 transition-opacity duration-200', !stack && 'sm:grid-cols-[1.75rem_minmax(0,3fr)_minmax(0,2fr)_auto]', side && 'lg:grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,16rem)_4.5rem_13rem]',
          bad && 'border-l-4 pl-1', bad === 'error' && 'border-l-destructive', bad === 'warn' && 'border-l-brand', rowClass?.(r))}
        style={delay(shown++)}
        key={keyOf(r, i)}
        data-line={(r as { line?: number }).line}
      >
        <span className="pt-0.5 text-right text-[12px] tabular-nums text-warm-meta">{numberAll ? i + 1 : r.question_no}</span>
        <span className="min-w-0 break-words text-[14px] text-foreground">
          {mark(r.question)}
          {r.fill && <span className="block text-[12px] text-warm-meta">Fill: {mark(r.fill)}</span>}
        </span>
        <span className={cn('col-start-2 min-w-0 break-words text-[14px] font-semibold text-foreground', !stack && 'sm:col-start-auto')}>
          {mark(r.answer)}
          {/* the level: beside the answer on a phone (or in a narrow column), in its own column wider */}
          {r.difficulty && <span className={cn('ml-2 text-[12px] font-normal text-warm-meta', !stack && 'sm:hidden')}>{LEVEL_NAMES[r.difficulty] ?? r.difficulty}</span>}
          {r.also?.length > 0 && <Options label="Also" items={r.also} mark={mark} />}
          {r.wrong_options?.length > 0 && <Options label="Wrong" items={r.wrong_options} mark={mark} />}
        </span>
        {!stack && (r.difficulty
          ? <span className="hidden pt-0.5 text-[12px] text-warm-meta sm:block">{LEVEL_NAMES[r.difficulty] ?? r.difficulty}</span>
          : <span className="hidden sm:block" />)}
        {(bad || (notIn && notIn.length > 0)) && (
          <p className="col-span-full pl-9 text-[12px] text-warm-meta sm:col-start-2 sm:pl-0">
            {bad ? <span className={bad === 'error' ? 'font-semibold text-destructive' : 'font-semibold text-brand-deep'}>Needs fixing: not sent as it is</span>
              : plays!.length ? <>Not in: {notIn!.join(' · ')}</> : 'Plays in no game'}
          </p>
        )}
        {unsure.includes(MEMORY_NOTE) && (
          // needs human review (Source: memory): the most important note, in its own colour and first
          <div className="col-span-full ml-9 flex items-start gap-1 rounded-lg bg-brand-subtle py-1 pl-2 pr-1 text-[12px] text-foreground ring-1 ring-brand/40 sm:col-start-2 sm:ml-0">
            <p className="min-w-0 flex-1 py-0.5"><b className="text-brand-deep">Needs human review:</b> {MEMORY_NOTE}</p>
            {onClearDoubts && unsure.length === 1 && clear}
          </div>
        )}
        {others.length > 0 && (
          <div className="col-span-full ml-9 flex items-start gap-1 rounded-lg bg-brand-blue-subtle py-1 pl-2 pr-1 text-[12px] text-foreground sm:col-start-2 sm:ml-0">
            {others.length === 1
              ? <p className="min-w-0 flex-1 py-0.5"><b className="text-brand-blue-deep">{doubtsLabel}:</b> {others[0]}</p>
              : (
                <div className="min-w-0 flex-1 space-y-1 py-0.5">
                  <p><b className="text-brand-blue-deep">{doubtsLabel}:</b></p>
                  {others.map((u, i) => <p key={i} className="flex gap-1.5"><span aria-hidden>{i + 1}.</span><span>{u}</span></p>)}
                </div>
              )}
            {onClearDoubts && clear}
          </div>
        )}
        {side && <div className="col-span-full pl-9 sm:col-start-2 sm:pl-0 lg:col-span-1 lg:col-start-5 lg:row-start-1">{side(r)}</div>}
        {extra && <div className="col-span-full pl-9 sm:col-start-2 sm:pl-0">{extra(r)}</div>}
      </div>,
    );
  });
  return <div>{out}</div>;
}

/** The page's loading block: the shape of a list, not a spinner. */
export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="space-y-2" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />)}
    </div>
  );
}

/** Something didn't load: say so plainly, with a way to try again. */
export function LoadFailed({ what, error, onRetry }: { what: string; error: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-2xl bg-destructive/10 px-4 py-4 text-[14px] text-foreground">
      <p><b>{what} did not load.</b> {error}</p>
      <button type="button" onClick={onRetry} className={cn(LINKISH, 'mt-1')}>Try again</button>
    </div>
  );
}

/** A plain note for "nothing here yet". */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl bg-muted px-4 py-8 text-center text-[14px] text-warm-secondary">{children}</div>;
}

/** A line's label ("Q:", "Chapter 4:") and the rest, the label a little lighter, as the Questions box shows it. */
export function Labelled({ body, kind }: { body: string; kind: LineKind | null }) {
  const label = kind ? body.match(/^[^:]{1,24}:/)?.[0] ?? '' : '';
  return <>{label && <span className="gl-label">{label}</span>}{body.slice(label.length)}</>;
}

/** Lines of the question format in the Questions box's colours (the guide's example, labels in its text). */
export function Coloured({ text }: { text: string }) {
  return <>{text.split('\n').map((l, i) => {
    const kind = lineKind(l);
    return <span key={i} className={kind ? `gl-${kind}` : undefined}>{i > 0 && '\n'}<Labelled body={l} kind={kind} /></span>;
  })}</>;
}

/**
 * Content that changes in place (a popup's steps): the box eases to the new content's height, and the new content (a
 * new `step`) rises in. Rings on its edges stay visible (a little padding inside the clip).
 */
export function Morph({ step, children, className }: { step: string; children: ReactNode; className?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={cn('games-morph -m-1 overflow-hidden p-1', className)} style={height === null ? undefined : { height: height + 8 }}>
      <div ref={inner}>
        <div key={step} className="games-morph-in">{children}</div>
      </div>
    </div>
  );
}

/**
 * The highlight behind the chosen tab of a row of tabs: it glides from the last one to `active` (the tab with
 * `data-pill={active}`). It goes inside the row, which is `relative`; the tabs sit above it (`relative z-[1]`) with no
 * background of their own when chosen. It follows the row as it wraps or resizes, and doesn't slide in on the first
 * showing. (It finds the row as its own parent, so it is right from the first showing.)
 */
export function SlidingPill({ active, className, line = false }: { active: string; className?: string; /** An underline under the tab, not a pill behind it (the games parts row). */ line?: boolean }) {
  const self = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const r = self.current?.parentElement;
    if (!r) return;
    const place = () => {
      const el = r.querySelector<HTMLElement>(`[data-pill="${active}"]`);
      setBox(el ? (line ? { x: el.offsetLeft + 12, y: el.offsetTop + el.offsetHeight - 2, w: Math.max(0, el.offsetWidth - 24), h: 2 } : { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }) : null);
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(r);
    for (const c of r.children) ro.observe(c);
    return () => ro.disconnect();
  }, [active, line]);
  useEffect(() => { if (box) placed.current = true; }, [box]);
  return (
    <span ref={self} aria-hidden className={cn('pointer-events-none absolute left-0 top-0 rounded-full contrast-more:ring-2 contrast-more:ring-foreground', placed.current && 'games-pill', !box && 'invisible', className)}
      style={box ? { transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h } : undefined} />
  );
}

/**
 * A part that opens and closes in place (a list, a reason box): it grows to its height as it opens and shrinks away as
 * it closes, starting from wherever it is, so a second click mid-way turns it around without a jump. Not on the first
 * showing, and at once with reduced motion.
 */
export function Reveal({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  // on the page while open, and while closing (until it has shrunk away)
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  const moving = useRef(false);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = open;
    if (before === open) return; // the first showing, or nothing changed
    const el = ref.current;
    if (!el) return;
    if (lessMotion() || typeof el.animate !== 'function') { if (!open) setPresent(false); return; }
    // from where it is now: its height mid-way through the last move, its full height if open, nothing if just put back
    const from = moving.current || before ? el.getBoundingClientRect().height : 0;
    for (const a of el.getAnimations()) a.cancel();
    const to = open ? el.scrollHeight : 0;
    el.style.overflow = 'hidden';
    moving.current = true;
    const a = el.animate([{ height: `${from}px`, opacity: open && !from ? 0 : 1 }, { height: `${to}px`, opacity: open ? 1 : 0 }],
      { duration: open ? 280 : 220, easing: EASE_SETTLE, fill: open ? 'none' : 'forwards', id: 'reveal' });
    a.onfinish = () => { moving.current = false; el.style.overflow = ''; if (!open) setPresent(false); };
  }, [open]);
  // flow-root: the margins inside it stay inside it, while it moves and after, so its height is the same either way and
  // nothing shifts when it settles
  return present ? <div ref={ref} className={cn('flow-root', className)}>{children}</div> : null;
}

/**
 * A message that comes in a card ("Target set", "Sent 12 questions", "All words found") and goes by itself (20 December
 * 2026, owner: "the green popups in cards should fade out"): it stays `after` ms to be read (longer while the pointer is
 * on it), then fades while what is below slides up, and is gone. A new `key` brings it back. With less motion it simply goes.
 */
export function FadeAway({ children, after = 6000, onGone, className }: { children: ReactNode; after?: number; onGone?: () => void; className?: string }) {
  const [stage, setStage] = useState<'shown' | 'fading' | 'closing' | 'gone'>('shown');
  const [held, setHeld] = useState(false);
  // the gap its row or column keeps around it: taken away as it closes, so nothing is left where it was
  const [pull, setPull] = useState<CSSProperties>({});
  const el = useRef<HTMLDivElement>(null);
  const gone = useRef(onGone);
  gone.current = onGone;
  // the pointer only holds it while it is still fully shown. The wait and the finish are two effects: as one, the change to
  // 'fading' cancelled the later timers, so every message stayed as an invisible box holding its space (28 December 2026)
  useEffect(() => {
    if (held || stage !== 'shown') return;
    const t = setTimeout(() => setStage('fading'), after);
    return () => clearTimeout(t);
  }, [after, held, stage]);
  // once it has started to fade it always finishes, pointer or not
  useEffect(() => {
    if (stage !== 'fading' && stage !== 'closing') return;
    const t = setTimeout(() => {
      if (stage === 'fading') { setStage('closing'); return; }
      setStage('gone');
      gone.current?.();
    }, lessMotion() ? 0 : 400);
    return () => clearTimeout(t);
  }, [stage]);
  useLayoutEffect(() => {
    const me = el.current;
    if (stage !== 'closing' || !me?.parentElement) return;
    const gap = parseFloat(getComputedStyle(me.parentElement).rowGap) || 0;
    if (!gap) return;
    // the gap above it when something is above, else the one below it
    setPull(me.previousElementSibling ? { marginTop: -gap } : me.nextElementSibling ? { marginBottom: -gap } : {});
  }, [stage]);
  if (stage === 'gone') return null;
  return (
    <div ref={el} data-fade-away={stage} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} style={pull}
      className={cn('grid transition-[grid-template-rows,opacity,margin] duration-[400ms] ease-out motion-reduce:transition-none', stage === 'closing' ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]', stage === 'shown' ? 'opacity-100' : 'opacity-0', className)}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
