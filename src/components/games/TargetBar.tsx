import { useEffect, useState } from 'react';
import { Check, Trophy } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import type { Leaderboard as Board, Target, TargetUnit } from '@/lib/games/rows';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { amountOf, share, shortDay, timeLeft } from '@/lib/games/target';
import { cn } from '@/lib/utils';

/** How far one person is: a thin bar that fills in the brand colour (green once reached) and "2 of 6 batches". */
export function TargetBar({ done, amount, unit, className }: { done: number; amount: number; unit: TargetUnit; className?: string }) {
  const reached = done >= amount;
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <div className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-valuemin={0} aria-valuemax={amount} aria-valuenow={Math.min(done, amount)}
        aria-label={`${done} of ${amountOf(amount, unit)}`}>
        <div className={cn('h-full origin-left rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none', reached ? 'bg-mint-solid' : 'bg-brand')}
          style={{ transform: `scaleX(${share(done, amount)})` }} />
      </div>
      <span className={cn('flex shrink-0 items-center gap-1 text-[13px] tabular-nums', reached ? 'font-semibold text-success-subtle-text' : 'text-warm-secondary')}>
        {reached && <Check aria-hidden className="size-3.5" />}
        {done} of {amountOf(amount, unit)}
      </span>
    </div>
  );
}

/** Approve questions, beside Details (20 December 2026, owner: "just have a x/X batches completed beside Details"): a member
 * with a target sees "2/6 batches completed"; anyone else (no target, or an HoD or admin) "2 batches completed", the last
 * 7 days. No all time. The end and the days left are in the hover title; a phone shows the numbers only. */
export function MyProgress({ target, checked, api }: { target: Target | null | undefined; checked?: number; /** With it, a press opens the leaderboard. */ api?: GamesApi }) {
  const [open, setOpen] = useState(false);
  const member = !!target && target.mine !== null;
  if (!member && checked === undefined) return null;
  const later = member && new Date(target.startsAt).getTime() > Date.now();
  const ended = member && !later && new Date(target.endsAt).getTime() <= Date.now();
  const reached = member && !later && target.mine! >= target.amount;
  const unit = member ? target.unit : 'batches';
  const many = member ? target.amount : checked!;
  const word = many === 1 ? (unit === 'batches' ? 'batch' : 'question') : unit;
  const title = !member ? 'In the last 7 days'
    : later ? `Your target starts ${shortDay(target.startsAt)}`
    : ended ? `Your last target · ${timeLeft(target)}`
    : `Your target · ends ${shortDay(target.endsAt)} · ${timeLeft(target)}`;
  const chip = (
    <p data-testid={member ? 'my-target' : 'my-checked'} title={title}
      className={cn('flex shrink-0 items-center gap-1 whitespace-nowrap text-[13px] tabular-nums', reached ? 'text-success-subtle-text' : 'text-warm-secondary')}>
      {reached && <Check aria-hidden className="size-3.5" />}
      <b className={cn('font-semibold', reached ? '' : 'text-foreground')}>{member ? `${target.mine}/${target.amount}` : checked!}</b>{' '}
      <span className="sr-only sm:not-sr-only">{word} completed{later ? `, starts ${shortDay(target.startsAt)}` : ''}</span>
    </p>
  );
  if (!api) return chip;
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`Leaderboard. You: ${member ? `${target.mine}/${target.amount}` : checked} ${word} completed`}
        className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        onClick={() => setOpen(true)}>
        <Trophy aria-hidden className="size-3.5 text-warm-meta" />
        {chip}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <Popup className="max-w-md gap-4 rounded-2xl bg-card">
          <LeaderboardBody api={api} open={open} />
        </Popup>
      </Dialog>
    </>
  );
}

const RANK = ['bg-amber-400/25 text-amber-800 dark:text-amber-200', 'bg-slate-400/25 text-slate-700 dark:text-slate-200', 'bg-orange-700/20 text-orange-900 dark:text-orange-200'];

/** The leaderboard (owner, 26 December 2026): opened from "2/6 batches completed" on Approve, the same for everyone on the team.
 * Who has checked something in this round of the target, most first; with no target, the batches of the last 7 days. Loaded
 * again each time it opens. */
function LeaderboardBody({ api, open }: { api: GamesApi; open: boolean }) {
  const [board, setBoard] = useState<Board | null | undefined>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError('');
    api.loadLeaderboard().then((b) => { if (live) setBoard(b); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [api, open]);
  const b = board;
  const what = b && (b.amount !== null
    ? `${amountOf(b.amount, b.unit)} each member · ${shortDay(b.startsAt)} → ${shortDay(b.endsAt!)}`
    : 'Batches and questions checked in the last 7 days');
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <DialogTitle className="flex items-center gap-2 pr-8"><Trophy aria-hidden className="size-5 text-brand" /> Leaderboard</DialogTitle>
        <DialogDescription>{what || 'Who has checked the most this round.'}</DialogDescription>
      </div>
      {error ? <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>
        : b === undefined ? <p className="text-[14px] text-warm-secondary">The leaderboard needs the latest games_pending.sql to be run first.</p>
        : b === null ? <p className="py-6 text-center text-[14px] text-warm-secondary" aria-live="polite">Loading the leaderboard…</p>
        : !b.people.length ? <p className="rounded-2xl bg-muted px-4 py-6 text-center text-[14px] text-warm-secondary">Nobody has checked anything yet{b.amount !== null ? ' this round' : ''}. Be the first.</p>
        : (
          <ol className="-mx-2 flex max-h-[60dvh] flex-col gap-1 overflow-y-auto" aria-label="Leaderboard">
            {b.people.map((p, i) => {
              const done = b.unit === 'questions' ? p.questions : p.batches;
              // the same counts share a rank
              const rank = b.people.findIndex((x) => x.batches === p.batches && x.questions === p.questions) + 1;
              return (
                <li key={`${p.name}-${i}`} className={cn('grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2.5 sm:grid-cols-[2rem_minmax(0,9rem)_minmax(0,1fr)]', p.me && 'bg-muted')}>
                  <span className={cn('flex size-8 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums', RANK[rank - 1] ?? 'text-warm-secondary')}>{rank}</span>
                  <p className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
                    <span className="truncate">{p.name}</span>
                    {p.me && <span className="shrink-0 rounded-full bg-brand-subtle px-2 py-0.5 text-[12px] font-semibold text-brand-deep">You</span>}
                  </p>
                  <div className="col-span-2 col-start-2 flex flex-col gap-1 sm:col-span-1 sm:col-start-3">
                    {b.amount !== null && <TargetBar done={done} amount={b.amount} unit={b.unit} />}
                    <p className={cn('text-[13px] tabular-nums text-warm-secondary', b.amount === null && 'sm:text-right')} data-testid="board-counts">
                      <b className="font-semibold text-foreground">{p.batches}</b> {p.batches === 1 ? 'batch' : 'batches'} · <b className="font-semibold text-foreground">{p.questions}</b> {p.questions === 1 ? 'question' : 'questions'}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
    </>
  );
}
