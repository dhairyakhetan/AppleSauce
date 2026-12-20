import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Game } from '@/lib/games/engine';
import type { Choice } from '@/lib/games/engine/choice';
import type { Crossword } from '@/lib/games/engine/crossword';
import type { FillIn } from '@/lib/games/engine/fill';
import type { Matching } from '@/lib/games/engine/matching';
import { mark, sameAnswer, type Mark } from '@/lib/games/engine/answers';
import { loose } from '@/lib/games/engine/shared';
import type { WordSearch } from '@/lib/games/engine/wordsearch';
import { cn } from '@/lib/utils';
import { btn, chip, plural } from './helpers';
import { FadeAway } from './shared';
import './games.css';

/* The five games, playable: matching (tap a question, then its answer), fill in the blank (type into the gap), multiple
   choice (tap an option), word search (drag across the letters, or tap the first and last letter) and crossword (tap a
   square and type). Each takes a puzzle already made and checked by src/lib/games/engine. `compact`: the small version
   in the Write questions preview. */

type Props = { onNext: () => void; compact?: boolean };

export function GameView({ game, onNext, compact = false }: { game: Game } & Props) {
  const body = game.type === 'matching' ? <MatchingGame g={game} onNext={onNext} compact={compact} />
    : game.type === 'fill' ? <FillGame g={game} onNext={onNext} compact={compact} />
    : game.type === 'wordsearch' ? <WordSearchGame g={game} onNext={onNext} compact={compact} />
    : game.type === 'choice' ? <ChoiceGame g={game} onNext={onNext} compact={compact} />
    : <CrosswordGame g={game} onNext={onNext} compact={compact} />;
  return <div className={cn('games-fit flex flex-col gap-3', compact && 'games-compact')}>{body}</div>;
}

function How({ children, compact }: { children: ReactNode; compact: boolean }) {
  return compact ? null : <p className="text-[14px] text-warm-secondary">{children}</p>;
}

function Progress({ done, total, children }: { done: number; total: number; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <span className="block h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${(100 * done) / total}%` }} />
      </div>
      <span className="text-[13px] tabular-nums text-warm-secondary">{done} of {total}</span>
      {children}
    </div>
  );
}

function Solved({ text, onNext, compact }: { text: string; onNext: () => void; compact: boolean }) {
  return (
    <FadeAway after={8000}>
      <div className="animate-fade-slide-up flex flex-wrap items-center gap-3 rounded-2xl bg-mint px-4 py-3" role="status">
        <span className="grid size-8 place-items-center rounded-full bg-success text-card"><Check className="size-4" aria-hidden /></span>
        <b className="flex-1 text-[15px] text-foreground">{text}</b>
        <button type="button" className={btn('dark', compact ? 'min-h-9 text-[13px]' : undefined)} onClick={onNext}>{compact ? 'Another one' : 'Next puzzle'}</button>
      </div>
    </FadeAway>
  );
}

// ---------------------------------------------------------------- matching

/** The colours a matched pair takes: every pair colour but the bright blue, which is what a picked card looks like. */
const PAIR_COLOURS = [0, 3, 2, 5, 4];

function MatchingGame({ g, onNext, compact }: { g: Matching } & Required<Props>) {
  const [sel, setSel] = useState<{ side: 'left' | 'right'; id: string } | null>(null);
  const [matched, setMatched] = useState<string[]>([]);
  const [wrong, setWrong] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState(0);
  /** The red flash of a wrong pair: a second wrong pair soon after gets its own full flash (the first one's timer is stopped). */
  const flashTimer = useRef(0);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const pick = (side: 'left' | 'right', id: string) => {
    if (matched.includes(id)) return;
    if (!sel || sel.side === side) { setSel(sel?.side === side && sel.id === id ? null : { side, id }); return; }
    if (sel.id === id) setMatched([...matched, id]);
    else {
      setWrong([`${sel.side}:${sel.id}`, `${side}:${id}`]);
      setMistakes((m) => m + 1);
      clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setWrong([]), 450);
    }
    setSel(null);
  };
  /** Each question's number and each answer's letter, so a matched pair can show its partner. */
  const numberOf = (id: string) => g.left.findIndex((x) => x.id === id) + 1;
  const letterOf = (id: string) => String.fromCharCode(65 + g.right.findIndex((x) => x.id === id));
  const done = matched.length === g.left.length;
  // the other side waits for a pick once one side has one
  const waiting = (side: 'left' | 'right') => !!sel && sel.side !== side;

  const column = (side: 'left' | 'right') => (
    <div className="flex min-w-0 flex-col gap-2">
      <h4 className="text-[12px] font-semibold text-warm-secondary">{side === 'left' ? 'Questions' : 'Answers'}</h4>
      <ul aria-label={side === 'left' ? 'Questions' : 'Answers'} className="flex flex-col gap-2">
        {g[side].map((x) => {
          const n = matched.indexOf(x.id);
          const on = sel?.side === side && sel.id === x.id;
          const bad = wrong.includes(`${side}:${x.id}`);
          // its own label (1, 2… or A, B…), and once matched its partner's beside it
          const own = side === 'left' ? String(numberOf(x.id)) : letterOf(x.id);
          const partner = side === 'left' ? letterOf(x.id) : String(numberOf(x.id));
          return (
            <li key={x.id}>
              <button type="button" data-id={x.id} disabled={n >= 0} onClick={() => pick(side, x.id)} aria-pressed={on}
                aria-label={`${own}: ${x.text}${n >= 0 ? `, matched with ${partner}` : ''}`}
                className={cn(
                  'group flex w-full items-center gap-2.5 rounded-xl border bg-card px-3 text-left text-foreground transition-[background-color,border-color,box-shadow,transform] duration-200 ease-out active:scale-press-card disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  compact ? 'min-h-11 py-1.5 text-[13px]' : 'min-h-[52px] py-2.5 text-[15px]',
                  side === 'right' && 'font-semibold',
                  n >= 0 ? `games-pair games-c${PAIR_COLOURS[n % PAIR_COLOURS.length]}`
                    : on ? 'border-brand-blue bg-brand-blue-subtle shadow-md'
                    : bad ? 'games-shake border-destructive bg-destructive/10'
                    : waiting(side) ? 'border-dashed border-brand-blue text-foreground hover:bg-brand-blue-subtle contrast-more:border-2 contrast-more:border-foreground'
                    : 'border-border shadow-sm hover:border-brand-blue hover:shadow-md',
                )}>
                <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold transition-colors duration-200',
                  n >= 0 ? 'games-pair-badge' : on ? 'bg-brand-blue text-brand-blue-foreground' : 'bg-muted text-warm-secondary')}>{own}</span>
                <span className="min-w-0 flex-1">{x.text}</span>
                {n >= 0 && <span aria-hidden className="games-pair-link shrink-0 animate-pop rounded-full px-2 py-0.5 text-[11px] font-semibold">{side === 'left' ? '→' : '←'} {partner}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <>
      <How compact={compact}>Tap a question, then its answer.</How>
      <Progress done={matched.length} total={g.left.length} />
      <div className={cn('grid gap-3', compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-[3fr_2fr] sm:gap-5')}>
        {column('left')}
        {column('right')}
      </div>
      {done && <Solved compact={compact} text={mistakes ? `All matched, with ${plural(mistakes, 'wrong try', 'wrong tries')}.` : 'All matched, first time.'} onNext={onNext} />}
    </>
  );
}

// ---------------------------------------------------------------- fill in the blank

/** Points as people say them: 4½, ½, 3. */
const points = (p: number) => (Number.isInteger(p) ? `${p}` : `${Math.floor(p) || ''}½`);

function FillGame({ g, onNext, compact }: { g: FillIn } & Required<Props>) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  /** right: a point; almost: a spelling slip, half a point; shown: the answer was revealed, no point. */
  const [state, setState] = useState<Record<string, Mark | 'shown'>>({});
  const [tries, setTries] = useState<Record<string, number>>({});
  /** The answers already marked wrong for each question: the same answer again (Enter twice, Check all) is not a new try. */
  const wrongSeen = useRef<Record<string, string[]>>({});
  const check = (r: FillIn['rows'][number]) => {
    const v = typed[r.id] ?? '';
    if (!v.trim() || (state[r.id] && state[r.id] !== 'wrong')) return;
    // compared the way answers are marked, so "5" then "-5" (or "x 2" then "x^2") are two different answers
    const seen = (wrongSeen.current[r.id] ??= []);
    if (seen.some((p) => sameAnswer(v, p))) { setState((s) => ({ ...s, [r.id]: 'wrong' })); return; }
    const m = mark(v, r, g.rows.filter((o) => o.id !== r.id));
    setState((s) => ({ ...s, [r.id]: m }));
    if (m === 'wrong') { seen.push(v); setTries((t) => ({ ...t, [r.id]: (t[r.id] ?? 0) + 1 })); }
  };
  const solved = g.rows.filter((r) => state[r.id] && state[r.id] !== 'wrong').length;
  const score = g.rows.reduce((n, r) => n + (state[r.id] === 'right' ? 1 : state[r.id] === 'almost' ? 0.5 : 0), 0);
  /** Nothing is marked while the gaps are being filled: once every gap has an answer, they are checked together. */
  const locked = (r: FillIn['rows'][number]) => !!state[r.id] && state[r.id] !== 'wrong';
  const typedIn = (r: FillIn['rows'][number]) => !!(typed[r.id] ?? '').trim();
  /** Still to answer: empty, or marked wrong and not changed since. */
  const open = (r: FillIn['rows'][number]) => !locked(r) && (!typedIn(r) || state[r.id] === 'wrong');
  const allIn = g.rows.every((r) => locked(r) || typedIn(r));
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const checkAll = () => g.rows.forEach(check);
  /** Enter: on to the next gap still to answer, going round; with every gap filled, check them all. */
  const enter = (i: number) => {
    const n = g.rows.length;
    for (let k = 1; k < n; k++) { const r = g.rows[(i + k) % n]; if (open(r)) { inputs.current[r.id]?.focus(); return; } }
    if (allIn) checkAll();
  };
  const unchecked = g.rows.filter((r) => typedIn(r) && !state[r.id]).length;

  return (
    <>
      <How compact={compact}>Type the missing words. Enter goes to the next gap; answers are checked once every gap is filled.</How>
      <Progress done={solved} total={g.rows.length}>
        <button type="button" className={chip(allIn && unchecked ? 'brand' : 'quiet')} disabled={!allIn || !unchecked} onClick={checkAll}
          title={allIn ? undefined : 'Fill every gap first'}>Check answers</button>
      </Progress>
      <ol className={cn('flex list-decimal flex-col gap-3 pl-6 marker:text-warm-meta', compact ? 'text-[14px] leading-9' : 'text-[17px] leading-[2.3]')}>
        {g.rows.map((r, i) => {
          const st = state[r.id];
          const locked = !!st && st !== 'wrong';
          const shown = r.answer;
          // another answer that counts, or a slip: the answer, spelt right, beside it
          const full = (st === 'right' || st === 'almost') && loose(typed[r.id] ?? '') !== loose(shown);
          return (
            <li key={r.id}>
              <span>{r.before}</span>
              <input ref={(el) => { inputs.current[r.id] = el; }}
                type="text" aria-label="Answer" autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint={allIn ? 'done' : 'next'}
                className={cn(
                  // wrong to right (or back to typing) fades from one colour to the next
                  'mx-1 inline-block h-10 max-w-full rounded-xl border px-2 text-center align-middle font-semibold outline-none transition-[background-color,border-color,color] duration-300 ease-out focus-visible:ring-2 focus-visible:ring-focus',
                  compact ? 'h-8 text-[14px]' : 'text-[17px]',
                  st === 'right' ? 'border-success bg-success-subtle-bg text-success-subtle-text'
                    : st === 'almost' ? 'border-brand bg-brand-subtle text-brand-deep'
                    : st === 'wrong' ? 'border-destructive bg-destructive/10'
                    : st === 'shown' ? 'border-border bg-muted text-warm-secondary'
                    // an empty gap reads as a place to write: a filled field, its edge blue while typing
                    : 'border-border bg-muted focus:border-brand-blue focus:bg-card',
                )}
                style={{ width: `${Math.min(26, Math.max(7, shown.length + 2))}ch` }}
                value={st === 'shown' ? shown : typed[r.id] ?? ''} readOnly={locked}
                onChange={(e) => { setTyped((t) => ({ ...t, [r.id]: e.target.value })); if (st === 'wrong') setState((s) => { const n = { ...s }; delete n[r.id]; return n; }); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enter(i); } }}
              />
              <span>{r.after}</span>
              {st === 'right' && <Check className="ml-1 inline size-5 animate-pop align-middle text-success" aria-label="Right" />}
              {st === 'almost' && (
                <span className="ml-1 inline-flex animate-pop items-center gap-1 rounded-full bg-brand-subtle px-2 align-middle text-[13px] font-semibold leading-6 text-brand-deep" aria-label="Almost: half a point for a spelling slip">½ Check the spelling</span>
              )}
              {full && <span className={cn('ml-2 inline-block animate-fade-slide-up align-middle text-[13px] font-semibold', st === 'almost' ? 'text-brand-deep' : 'text-success-subtle-text')}>{shown}</span>}
              {st === 'wrong' && (tries[r.id] ?? 0) >= 2 && (
                <button type="button" className={chip('quiet', 'ml-2 align-middle')} onClick={() => setState((s) => ({ ...s, [r.id]: 'shown' }))}>Show answer</button>
              )}
            </li>
          );
        })}
      </ol>
      {solved === g.rows.length && <Solved compact={compact} text={`${points(score)} of ${g.rows.length} points.`} onNext={onNext} />}
    </>
  );
}

// ---------------------------------------------------------------- multiple choice

function ChoiceGame({ g, onNext, compact }: { g: Choice } & Required<Props>) {
  /** The options tried for each question; a question is done once its answer is among them. */
  const [tried, setTried] = useState<Record<string, string[]>>({});
  const pick = (id: string, option: string) => setTried((t) => (t[id]?.includes(option) ? t : { ...t, [id]: [...(t[id] ?? []), option] }));
  const isDone = (r: Choice['rows'][number]) => (tried[r.id] ?? []).includes(r.answer);
  const done = g.rows.filter(isDone).length;
  const firstTime = g.rows.filter((r) => tried[r.id]?.[0] === r.answer).length;

  return (
    <>
      <How compact={compact}>Tap the right answer.</How>
      <Progress done={done} total={g.rows.length} />
      {/* each question its own card, its options a list of choices with a letter each, so one question never runs into
          the next and the options read as options */}
      <ol className={cn('flex flex-col', compact ? 'gap-2.5' : 'gap-3')}>
        {g.rows.map((r, qi) => {
          const mine = tried[r.id] ?? [];
          const finished = isDone(r);
          return (
            <li key={r.id} className={cn('flex flex-col rounded-2xl ring-1 transition-colors duration-300',
              compact ? 'gap-2 p-3' : 'gap-3 p-4 sm:p-5', finished ? 'bg-success-subtle-bg ring-transparent' : 'bg-muted/50 ring-border')}>
              <div className="flex items-start gap-2.5">
                <span className={cn('mt-px shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors duration-300',
                  finished ? 'bg-success text-card' : 'bg-card text-warm-secondary ring-1 ring-border')}>
                  {finished ? <Check className="inline size-3 align-[-1px]" aria-hidden /> : null} {qi + 1} of {g.rows.length}
                </span>
                <p className={cn('font-semibold text-foreground', compact ? 'text-[14px]' : 'text-[16px] leading-snug')}>{r.question}</p>
              </div>
              <div className={cn('grid gap-2', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')} role="group" aria-label={`Options for question ${qi + 1}`}>
                {r.options.map((o, oi) => {
                  const chosen = mine.includes(o);
                  const right = o === r.answer;
                  const letter = String.fromCharCode(65 + oi);
                  return (
                    <button key={o} type="button" disabled={finished || chosen} onClick={() => pick(r.id, o)}
                      aria-pressed={chosen} aria-label={`${letter}: ${o}${chosen ? (right ? ', right' : ', not this one') : ''}`}
                      className={cn(
                        // a choice: a lettered circle and the option, on a card with an edge; a wrong pick fades to red and
                        // stays out, the right one to green, and the rest step back once it is found
                        'group flex w-full items-center gap-3 rounded-xl border bg-card px-3 text-left font-semibold transition-[background-color,border-color,color,opacity,transform,box-shadow] duration-200 ease-out active:scale-press-card disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                        compact ? 'min-h-11 py-1.5 text-[13px]' : 'min-h-[52px] py-2.5 text-[15px]',
                        chosen && right ? 'border-success bg-success-subtle-bg text-success-subtle-text'
                          : chosen ? 'border-destructive/60 bg-destructive/10 text-foreground'
                          : finished ? 'border-transparent text-warm-secondary opacity-50'
                          : 'border-border text-foreground shadow-sm hover:border-brand-blue hover:shadow-md',
                      )}>
                      <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold transition-colors duration-200',
                        chosen && right ? 'bg-success text-card' : chosen ? 'bg-destructive text-destructive-foreground'
                          : 'bg-muted text-warm-secondary group-hover:bg-brand-blue-subtle group-hover:text-brand-blue-deep')}>
                        {chosen && right ? <Check className="size-4" /> : letter}
                      </span>
                      <span className="min-w-0 flex-1">{o}</span>
                      {chosen && !right && <span className="shrink-0 animate-pop text-[12px] font-semibold text-destructive">Not this one</span>}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>
      {done === g.rows.length && <Solved compact={compact} text={`${firstTime} of ${g.rows.length} right first time.`} onNext={onNext} />}
    </>
  );
}

// ---------------------------------------------------------------- word search

type Cell = [number, number];
const cellsOf = (w: WordSearch['words'][number]): Cell[] => Array.from({ length: w.word.length }, (_, i) => [w.row + w.dr * i, w.col + w.dc * i]);
const sameCells = (a: Cell[], b: Cell[]) => a.length === b.length && (a.every((c, i) => c[0] === b[i][0] && c[1] === b[i][1]) || a.every((c, i) => c[0] === b[b.length - 1 - i][0] && c[1] === b[b.length - 1 - i][1]));

function WordSearchGame({ g, onNext, compact }: { g: WordSearch } & Required<Props>) {
  const [found, setFound] = useState<string[]>([]);
  /** The highlight being drawn: from the centre of `from`, along `dir` (one of the eight), `len` px long (it follows
   * the finger exactly, between letters too), `cells` the letters it covers now. `miss`: let go on no word. */
  const [sel, setSel] = useState<{ from: Cell; dir: Cell; len: number; cells: Cell[]; miss?: boolean; settle?: boolean } | null>(null);
  const [anchor, setAnchor] = useState<Cell | null>(null); // first tap of tap-tap selection
  const [showWords, setShowWords] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: Cell; x: number; y: number; moved: boolean } | null>(null);
  const n = g.size;

  /** The grid's size on screen now, a square's side, and the square under a point (or null off the grid). */
  const box = () => { const r = gridRef.current!.getBoundingClientRect(); return { r, cell: r.width / n }; };
  const cellAt = (x: number, y: number): Cell | null => {
    const { r, cell } = box();
    const row = Math.floor((y - r.top) / cell), col = Math.floor((x - r.left) / cell);
    return row >= 0 && row < n && col >= 0 && col < n ? [row, col] : null;
  };
  /** From a square towards a point: the nearest of the eight directions, and how far along it the point is (px),
   * no further than the grid goes. */
  const along = (from: Cell, x: number, y: number) => {
    const { r, cell } = box();
    const dx = x - (r.left + (from[1] + 0.5) * cell), dy = y - (r.top + (from[0] + 0.5) * cell);
    if (Math.hypot(dx, dy) < cell * 0.3) return { dir: [0, 1] as Cell, len: 0, step: cell };
    const oct = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const dir: Cell = [Math.round(Math.sin((oct * Math.PI) / 4)), Math.round(Math.cos((oct * Math.PI) / 4))];
    const step = cell * Math.hypot(dir[0], dir[1]);
    let most = n;
    while (most > 0 && (from[0] + dir[0] * most < 0 || from[0] + dir[0] * most >= n || from[1] + dir[1] * most < 0 || from[1] + dir[1] * most >= n)) most--;
    const len = Math.max(0, Math.min(most * step, (dx * dir[1] + dy * dir[0]) / Math.hypot(dir[0], dir[1])));
    return { dir, len, step };
  };
  const cellsFrom = (from: Cell, dir: Cell, count: number): Cell[] => Array.from({ length: count + 1 }, (_, i) => [from[0] + dir[0] * i, from[1] + dir[1] * i]);
  const follow = (from: Cell, x: number, y: number) => {
    const { dir, len, step } = along(from, x, y);
    setSel({ from, dir, len, cells: cellsFrom(from, dir, Math.round(len / step)) });
  };
  /** Let go: the highlight settles on whole letters; a word found keeps it in its colour, anything else fades out red. */
  const finish = (from: Cell, dir: Cell, count: number) => {
    const cells = cellsFrom(from, dir, count);
    const step = box().cell * Math.hypot(dir[0], dir[1]);
    const hit = g.words.find((w) => !found.includes(w.id) && sameCells(cellsOf(w), cells));
    if (hit) { setFound((f) => [...f, hit.id]); setSel(null); return; }
    if (count < 1) { setSel(null); return; }
    setSel({ from, dir, len: count * step, cells, miss: true, settle: true });
    window.setTimeout(() => setSel((s) => (s?.miss ? null : s)), 420);
  };

  const done = found.length === g.words.length;
  const colourOf = (id: string) => found.indexOf(id) % 6;
  const foundCells = useMemo(() => {
    const m = new Map<string, number>();
    found.forEach((id, i) => { for (const c of cellsOf(g.words.find((w) => w.id === id)!)) m.set(`${c[0]},${c[1]}`, i % 6); });
    return m;
  }, [found, g.words]);
  const onSel = new Set((sel?.cells ?? []).map((c) => `${c[0]},${c[1]}`));
  /** A highlight: from a square's centre along a direction, `len` long (a CSS length), its ends round, as wide as most
   * of a square. */
  const capsule = (from: Cell, dir: Cell, len: string) => ({
    left: `calc(var(--cell) * ${from[1] + 0.5} - var(--cell) * 0.41)`,
    top: `calc(var(--cell) * ${from[0] + 0.5} - var(--cell) * 0.41)`,
    width: `calc(${len} + var(--cell) * 0.82)`,
    transform: `rotate(${Math.atan2(dir[0], dir[1])}rad)`,
  });

  return (
    <>
      <How compact={compact}>Drag across a word, or tap its first and last letter. Words run across, down or diagonally.</How>
      <Progress done={found.length} total={g.words.length}>
        <label className="flex items-center gap-1.5 text-[13px] text-warm-secondary">
          <input type="checkbox" className="size-4 accent-brand" checked={showWords} onChange={(e) => setShowWords(e.target.checked)} /> Show the words
        </label>
      </Progress>
      <div className="flex flex-wrap items-start gap-4">
        <div className="max-w-full overflow-x-auto">
          <div ref={gridRef}
            className="games-ws-grid" style={{ ['--n' as string]: n }} role="grid" aria-label="Word search"
            onPointerDown={(e) => {
              const c = cellAt(e.clientX, e.clientY);
              if (!c) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              if (anchor) { // the second tap of tap-tap: from the first letter to this one
                const { dir, len, step } = along(anchor, e.clientX, e.clientY);
                setAnchor(null);
                finish(anchor, dir, Math.round(len / step));
                return;
              }
              drag.current = { from: c, x: e.clientX, y: e.clientY, moved: false };
              setSel({ from: c, dir: [0, 1], len: 0, cells: [c] });
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
              if (d.moved) follow(d.from, e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (!d) return;
              if (!d.moved) { setAnchor(d.from); setSel({ from: d.from, dir: [0, 1], len: 0, cells: [d.from] }); return; } // a tap: wait for the last letter
              const { dir, len, step } = along(d.from, e.clientX, e.clientY);
              finish(d.from, dir, Math.round(len / step));
            }}
            onPointerCancel={() => { drag.current = null; setSel(null); }}
          >
            {/* the words found, each circled in its colour, under the letters */}
            {found.map((id) => { const w = g.words.find((x) => x.id === id)!; return (
              <span key={id} aria-hidden className={cn('games-ws-cap is-found', `games-c${colourOf(id)}`)} style={capsule([w.row, w.col], [w.dr, w.dc], `var(--cell) * ${(w.word.length - 1) * Math.hypot(w.dr, w.dc)}`)} />
            ); })}
            {sel && <span aria-hidden className={cn('games-ws-cap', sel.miss && 'is-miss', sel.settle && 'is-settling')} style={capsule(sel.from, sel.dir, `${sel.len}px`)} />}
            {g.grid.map((row, r) => [...row].map((ch, c) => {
              const k = `${r},${c}`;
              const col = foundCells.get(k);
              return (
                <span key={k} data-r={r} data-c={c} role="gridcell"
                  className={cn('games-ws-cell', col !== undefined && `found games-c${col}`, onSel.has(k) && 'on')}>{ch}</span>
              );
            }))}
          </div>
        </div>
        <ol className={cn('flex min-w-[220px] flex-1 list-decimal flex-col gap-1.5 pl-5 marker:text-warm-meta', compact ? 'text-[13px]' : 'text-[15px]')}>
          {g.words.map((w) => {
            const got = found.includes(w.id);
            return (
              <li key={w.id} className="transition-colors duration-300">
                {showWords || got ? <b className={cn(got && 'text-success line-through')}>{w.word}</b> : <span>{w.clue} <span className="text-warm-meta">({w.word.length})</span></span>}
                {got && !showWords && <span className="text-warm-meta"> · {w.clue}</span>}
              </li>
            );
          })}
        </ol>
      </div>
      {done && <Solved compact={compact} text="All words found." onNext={onNext} />}
    </>
  );
}

// ---------------------------------------------------------------- crossword

function CrosswordGame({ g, onNext, compact }: { g: Crossword } & Required<Props>) {
  const blank = () => g.grid.map((row) => [...row].map((ch) => (ch === '#' ? '#' : '')));
  const [letters, setLetters] = useState<string[][]>(blank);
  const [cur, setCur] = useState<{ r: number; c: number; dir: 'across' | 'down' }>(() => ({ r: g.clues[0].row, c: g.clues[0].col, dir: g.clues[0].dir }));
  const [active, setActive] = useState(!compact); // the preview doesn't grab the keyboard until it is tapped
  const input = useRef<HTMLInputElement>(null);

  type Clue = Crossword['clues'][number];
  const numberAt = useMemo(() => new Map(g.clues.map((cl) => [`${cl.row},${cl.col}`, cl.n])), [g.clues]);
  const cellsOfClue = (cl: Clue): Cell[] => Array.from({ length: cl.answer.length }, (_, i) => (cl.dir === 'across' ? [cl.row, cl.col + i] : [cl.row + i, cl.col]));
  const clueAt = (r: number, c: number, dir: 'across' | 'down') => g.clues.find((cl) => cl.dir === dir && cellsOfClue(cl).some(([y, x]) => y === r && x === c));
  const clue = clueAt(cur.r, cur.c, cur.dir) ?? clueAt(cur.r, cur.c, cur.dir === 'across' ? 'down' : 'across')!;
  const inWord = new Set(cellsOfClue(clue).map(([y, x]) => `${y},${x}`));
  const isFull = (cl: Clue, L = letters) => cellsOfClue(cl).every(([y, x]) => L[y][x]);
  /** Nothing is marked while it is being filled in: once every square has a letter, it is all checked at once. */
  const allIn = g.grid.every((row, r) => [...row].every((ch, c) => ch === '#' || letters[r][c]));
  const wrongAt = (r: number, c: number) => allIn && letters[r][c] !== g.grid[r][c];
  const wrongLetters = allIn ? g.grid.reduce((n, row, r) => n + [...row].filter((ch, c) => ch !== '#' && letters[r][c] !== ch).length, 0) : 0;
  const done = allIn && !wrongLetters;

  useEffect(() => { if (active) input.current?.focus({ preventScroll: true }); }, [cur, active]);

  /** The next clue with a square still empty (`by` -1: the one before), after `from`, going round; null when all are full. */
  const nextOpen = (from: Clue, by: 1 | -1, L = letters) => {
    const n = g.clues.length;
    const i = g.clues.indexOf(from);
    for (let k = 1; k <= n; k++) { const cl = g.clues[(i + by * k + n * n) % n]; if (!isFull(cl, L)) return cl; }
    return null;
  };
  /** With every square filled and some wrong: the next clue with a wrong letter (`by` -1: the one before), or null. */
  const nextWrong = (from: Clue, by: 1 | -1, L = letters) => {
    const n = g.clues.length;
    const i = g.clues.indexOf(from);
    for (let k = 1; k <= n; k++) { const cl = g.clues[(i + by * k + n * n) % n]; if (cellsOfClue(cl).some(([y, x]) => L[y][x] !== g.grid[y][x])) return cl; }
    return null;
  };
  /** A clue's first empty square, else its first wrong one once all is filled (or its first square). */
  const goTo = (cl: Clue, L = letters) => {
    const full = g.grid.every((row, r) => [...row].every((ch, c) => ch === '#' || L[r][c]));
    const [r, c] = cellsOfClue(cl).find(([y, x]) => !L[y][x]) ?? (full ? cellsOfClue(cl).find(([y, x]) => L[y][x] !== g.grid[y][x]) : undefined) ?? [cl.row, cl.col];
    setActive(true);
    setCur({ r, c, dir: cl.dir });
  };
  const select = (r: number, c: number) => {
    if (g.grid[r][c] === '#') return;
    setActive(true);
    const both = clueAt(r, c, 'across') && clueAt(r, c, 'down');
    const dir = r === cur.r && c === cur.c && both ? (cur.dir === 'across' ? 'down' : 'across') : clueAt(r, c, cur.dir) ? cur.dir : clueAt(r, c, 'across') ? 'across' : 'down';
    setCur({ r, c, dir });
  };
  const type = (ch: string) => {
    if (done) return;
    const L = letters.map((row, r) => row.map((v, c) => (r === cur.r && c === cur.c ? ch : v)));
    setLetters(L);
    if (!ch) return;
    // on to the next empty square of the word; a word just finished goes on to the next clue not yet answered
    const cells = cellsOfClue(clue);
    const i = cells.findIndex(([y, x]) => y === cur.r && x === cur.c);
    const empty = cells.slice(i + 1).find(([y, x]) => !L[y][x]);
    if (empty) { setCur({ r: empty[0], c: empty[1], dir: clue.dir }); return; }
    // (with every square now filled: on to the next word with a wrong letter)
    if (isFull(clue, L)) { const nc = nextOpen(clue, 1, L) ?? nextWrong(clue, 1, L); if (nc && nc !== clue) goTo(nc, L); return; }
    const next = cells[i + 1];
    if (next) setCur({ r: next[0], c: next[1], dir: clue.dir });
  };
  const reveal = (cells: Cell[]) => setLetters((L) => L.map((row, r) => row.map((v, c) => (cells.some(([y, x]) => y === r && x === c) ? g.grid[r][c] : v))));

  const keys = (e: KeyboardEvent) => {
    if (/^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); type(e.key.toUpperCase()); }
    else if (e.key === 'Backspace') {
      // on an empty square, go back one and clear that one
      e.preventDefault();
      back();
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key as 'ArrowUp']!;
      const r = cur.r + dr, c = cur.c + dc;
      if (g.grid[r]?.[c] && g.grid[r][c] !== '#') setCur({ r, c, dir: dr ? 'down' : 'across' });
    } else if (e.key === 'Enter') {
      // the next clue not yet answered, or once all is filled the next with a wrong letter (Shift: the one before). Tab is
      // left alone, so the keyboard can leave the crossword
      e.preventDefault();
      const nc = allIn ? nextWrong(clue, e.shiftKey ? -1 : 1) : nextOpen(clue, e.shiftKey ? -1 : 1);
      if (nc) goTo(nc);
    }
  };
  /** Backspace from an Android keyboard: it sends no key, only the hidden box's one space being deleted. */
  const back = () => {
    if (letters[cur.r][cur.c]) { type(''); return; }
    const cells = cellsOfClue(clue);
    const prev = cells[cells.findIndex(([y, x]) => y === cur.r && x === cur.c) - 1];
    if (!prev) return;
    setCur({ r: prev[0], c: prev[1], dir: clue.dir });
    setLetters((L) => L.map((row, r) => row.map((v, c) => (r === prev[0] && c === prev[1] ? '' : v))));
  };

  const filled = g.clues.filter((cl) => isFull(cl)).length;

  return (
    <>
      <How compact={compact}>Tap a square and type. Enter goes to the next clue; the grid is checked when it's full.</How>
      <Progress done={filled} total={g.clues.length}>
        <button type="button" className={chip('quiet')} onClick={() => { reveal(cellsOfClue(clue)); input.current?.focus({ preventScroll: true }); }}>Reveal word</button>
      </Progress>
      {allIn && !done && (
        <p className="animate-fade-slide-up rounded-2xl bg-destructive/10 px-4 py-2.5 text-[14px] text-foreground" role="status">
          <b>{plural(wrongLetters, 'letter is', 'letters are')} wrong</b>, crossed out in red. Change {wrongLetters === 1 ? 'it' : 'them'} and the crossword checks again.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex max-w-full flex-col gap-2">
          {/* the clue being answered, just above the grid: as wide as the grid (w-0 min-w-full: it never widens the column,
              so the clue list beside it stays put) and two lines tall at least, so the grid doesn't move as clues change */}
          <p title={clue.clue} className={cn('w-0 min-w-full rounded-2xl bg-brand-blue-subtle px-3.5 py-2 text-brand-blue-deep',
            // two lines, never more (a longer clue is cut short here; the list beside the grid has it whole)
            compact ? 'h-[3.25rem] text-[13px] leading-[1.35]' : 'h-[3.75rem] text-[15px] leading-[1.4]')} aria-live="polite">
            <span className="line-clamp-2">
            <b className="mr-1.5 capitalize">{clue.n} {clue.dir}</b>{clue.clue} <span className="opacity-90">{clue.enumeration}</span>
            </span>
          </p>
          <div className="relative max-w-full overflow-x-auto">
            <div className="games-cw-grid" style={{ ['--cols' as string]: g.cols, ['--rows' as string]: g.grid.length }} onClick={() => { setActive(true); input.current?.focus({ preventScroll: true }); }}>
              {g.grid.map((row, r) => [...row].map((ch, c) => {
                const k = `${r},${c}`;
                if (ch === '#') return <span key={k} className="games-cw-cell is-block" />;
                const v = letters[r][c];
                return (
                  <button key={k} type="button" tabIndex={-1} data-r={r} data-c={c} aria-label={`Row ${r + 1}, column ${c + 1}${v ? `, ${v}` : ''}`}
                    className={cn('games-cw-cell', inWord.has(k) && 'word', r === cur.r && c === cur.c && 'cur', wrongAt(r, c) && 'bad', done && 'done')}
                    onClick={(e) => { e.stopPropagation(); select(r, c); }}>
                    {numberAt.has(k) && <span className="games-cw-n">{numberAt.get(k)}</span>}
                    <span className="games-cw-l">{v}</span>
                  </button>
                );
              }))}
            </div>
            {/* holds one space, so a phone keyboard's Backspace has something to delete (and tells us) */}
            <input ref={input} className="games-cw-input" aria-label="Type a letter" autoCapitalize="characters" autoComplete="off" spellCheck={false} value=" "
              onKeyDown={keys}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) { back(); return; }
                const ch = v.replace(/\s/g, '').slice(-1);
                if (/^[a-z]$/i.test(ch)) type(ch.toUpperCase());
              }} />
          </div>
        </div>
        <div className={cn('flex min-w-[220px] flex-1 flex-col gap-3', compact ? 'text-[13px]' : 'text-[15px]')}>
          {(['across', 'down'] as const).map((dir) => (
            <div key={dir}>
              <h4 className="mb-1 text-[12px] font-semibold text-warm-secondary">{dir === 'across' ? 'Across' : 'Down'}</h4>
              <ol className="flex flex-col gap-0.5">
                {g.clues.filter((cl) => cl.dir === dir).map((cl) => {
                  const full = isFull(cl);
                  const wrong = allIn && cellsOfClue(cl).some(([y, x]) => letters[y][x] !== g.grid[y][x]);
                  return (
                    <li key={`${cl.n}${dir}`}>
                      <button type="button" data-n={cl.n} data-dir={dir}
                        className={cn('w-full rounded-xl px-2.5 py-1.5 text-left transition-colors duration-200 hover:bg-muted',
                          cl === clue && 'bg-brand-blue-subtle hover:bg-brand-blue-subtle',
                          wrong ? 'text-destructive' : done ? 'text-success' : full && 'text-warm-secondary')}
                        onClick={() => goTo(cl)}>
                        <b className="mr-1.5">{cl.n}</b>{cl.clue} <span className="text-warm-secondary">{cl.enumeration}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      </div>
      {done && <Solved compact={compact} text="Crossword complete." onNext={onNext} />}
    </>
  );
}
