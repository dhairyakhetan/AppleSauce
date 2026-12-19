import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { Game, Item } from '@/lib/games/engine';
import { gamesOf, type OneGame } from '@/lib/games/one-question';
import type { BankQuestion } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { GameView } from './GameView';
import { chip, GAME_NAMES, lessMotion, plural, useLatch } from './helpers';

/** How long the site's popups take to slide in (`overlay-modal`). */
const SLIDE_MS = 260;
import { SlidingPill } from './shared';

/* "Games" on Approve questions: one question in every game it can go in, one after another, playable, as a student would get it
   (lib/games/one-question.ts). The games it is left out of are listed under them with the reason. */

/** The puzzles for a question, kept by its words and its batch's: made while the ⋯ menu is open (`warmGames`), so the popup has
 * them at once and its slide-up isn't held back by the making (about 100 ms). */
const made = new Map<string, OneGame[]>();
const keyOf = (q: BankQuestion, others: BankQuestion[]) => [q, ...others].map((x) => [x.id, x.question, x.answer, x.fill, x.also.join(';'), x.wrong_options.join(';')].join('|')).join('\n');
function gamesFor(q: BankQuestion, others: BankQuestion[]): OneGame[] {
  const k = keyOf(q, others);
  let g = made.get(k);
  if (!g) {
    g = gamesOf(itemOf(q), others.map(itemOf));
    if (made.size > 50) made.clear();
    made.set(k, g);
  }
  return g;
}
/** Makes them a moment after the ⋯ menu opens, while nothing else is moving. */
export function warmGames(q: BankQuestion, others: BankQuestion[]) {
  setTimeout(() => gamesFor(q, others), 120);
}

const itemOf = (q: BankQuestion): Item => ({ id: q.id, question: q.question, answer: q.answer, also: q.also ?? [], fill: q.fill ?? null, wrong: q.wrong_options ?? [], level: q.difficulty });

/** Where this question is in a puzzle shared with others of its batch. */
function findIt(g: Game, id: string): string {
  if (g.type === 'crossword') { const c = g.clues.find((x) => x.id === id); return c ? `This question is ${c.n} ${c.dir === 'across' ? 'Across' : 'Down'}.` : ''; }
  if (g.type === 'wordsearch') { const w = g.words.find((x) => x.id === id); return w ? `This question's word is ${w.word}.` : ''; }
  return '';
}

function Body({ q, others }: { q: BankQuestion; others: BankQuestion[] }) {
  // made once when it opens (Body is keyed by the question's words): the page renewing its batches doesn't remake a puzzle being played
  const [all] = useState(() => gamesFor(q, others));
  const plays = all.filter((g) => g.game);
  const out = all.filter((g) => !g.game);
  const [at, setAt] = useState(0);
  const [round, setRound] = useState(0);
  const now = plays[Math.min(at, plays.length - 1)];
  const go = (i: number) => { setAt(i); setRound((r) => r + 1); };
  // the puzzle is drawn once the popup has slid in (a crossword takes about 80 ms to draw, which would eat the start of the slide)
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDrawn(true), lessMotion() ? 0 : SLIDE_MS);
    return () => clearTimeout(t);
  }, []);
  const notIn = out.length > 0 && (
    <ul className="flex flex-col gap-1 text-[13px] text-warm-secondary" aria-label="Not in">
      {out.map((g) => <li key={g.type}><b className="text-foreground">Not in {GAME_NAMES[g.type].toLowerCase()}:</b> {g.why}</li>)}
    </ul>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <p className="text-[14px] text-foreground"><b>{q.question}</b> <span className="text-warm-meta">Answer: {q.answer}</span></p>
      {plays.length > 0 ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div role="tablist" aria-label="Game" className="relative flex min-w-0 shrink items-center gap-1 overflow-x-auto rounded-full bg-card p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SlidingPill active={now.type} className="bg-muted" />
              {plays.map((g, i) => (
                <button key={g.type} type="button" role="tab" data-pill={g.type} aria-selected={g === now} onClick={() => go(i)}
                  className={cn('relative z-[1] h-8 shrink-0 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    g === now ? 'text-foreground' : 'text-warm-secondary hover:text-foreground')}>
                  {GAME_NAMES[g.type]}
                </button>
              ))}
            </div>
          </div>
          {now.joined > 0 && <p className="text-[12px] text-warm-meta">{findIt(now.game!, q.id)} With {plural(now.joined, 'other question')} of its batch: a {GAME_NAMES[now.type].toLowerCase()} needs at least 3.</p>}
          <div className="rounded-2xl bg-card p-4">
            {drawn ? <GameView key={`${now.type}|${round}`} game={now.game!} onNext={() => go((at + 1) % plays.length)} />
              : <p className="py-10 text-center text-[13px] text-warm-meta">Making the puzzle…</p>}
          </div>
          {notIn}
          {/* stays at the bottom of the popup while a tall puzzle scrolls */}
          <div className="sticky -bottom-6 -mx-6 -mb-6 mt-auto flex items-center justify-between gap-2 border-t border-border bg-muted px-6 py-3">
            <button type="button" className={chip('card')} disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft aria-hidden /> Back</button>
            <span className="text-[12px] tabular-nums text-warm-meta">{at + 1} of {plays.length}</span>
            <button type="button" className={chip('brand')} disabled={at >= plays.length - 1} onClick={() => go(at + 1)}>Next game <ChevronRight aria-hidden /></button>
          </div>
        </>
      ) : <><p className="rounded-2xl bg-card p-4 text-[14px] text-warm-secondary">It isn't in any game yet.</p>{notIn}</>}
    </div>
  );
}

/* Opened from Approve questions through this small store, not Approve's own state: opening it then redraws the popup only, not the
   whole list of questions (which held back the start of its slide). */
type Open = { q: BankQuestion; others: BankQuestion[] } | null;
let current: Open = null;
const listeners = new Set<() => void>();
const set = (v: Open) => { current = v; listeners.forEach((f) => f()); };
export const openGames = (q: BankQuestion, others: BankQuestion[]) => set({ q, others });
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export function QuestionGames() {
  const open = useSyncExternalStore(subscribe, () => current, () => null);
  const shown = useLatch(open);
  useEffect(() => () => set(null), []); // leaving Approve closes it
  return (
    <Dialog open={!!open} onOpenChange={(o) => { if (!o) set(null); }}>
      <DialogContent className="flex h-[min(90dvh,46rem)] max-w-2xl flex-col overflow-y-auto rounded-2xl bg-muted lg:max-w-4xl">
        <DialogTitle>How it plays</DialogTitle>
        <DialogDescription className="sr-only">This question in every game it can go in, one after another.</DialogDescription>
        {shown && <Body key={`${shown.q.id}|${shown.q.question}|${shown.q.answer}|${shown.q.fill}|${shown.q.wrong_options.join(';')}|${shown.q.also.join(';')}`} q={shown.q} others={shown.others} />}
      </DialogContent>
    </Dialog>
  );
}
