import { useEffect, useState } from 'react';
import { CalendarDays, Check, Crown, Timer, Trophy, Users } from 'lucide-react';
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
        <Popup className="max-w-md gap-0 overflow-hidden rounded-3xl bg-card p-0 [&>button:last-of-type]:!bg-white/10 [&>button:last-of-type]:!text-white">
          <LeaderboardBody api={api} open={open} />
        </Popup>
      </Dialog>
    </>
  );
}

/** A colour for each person's initials, picked from their name so it stays the same. */
const AVATAR = ['bg-sky-500', 'bg-violet-500', 'bg-emerald-500', 'bg-rose-500', 'bg-amber-500', 'bg-teal-500', 'bg-fuchsia-500', 'bg-indigo-500'];
const avatarOf = (name: string) => AVATAR[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR.length];
const initials = (name: string) => name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/** The podium's three places: gold, silver and bronze, each with its height (first is tallest). */
const PLACES = {
  1: { ring: 'ring-amber-400', block: 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950', h: 'h-28', delay: 360 },
  2: { ring: 'ring-slate-300', block: 'bg-gradient-to-b from-slate-200 to-slate-400 text-slate-900', h: 'h-20', delay: 180 },
  3: { ring: 'ring-orange-400', block: 'bg-gradient-to-b from-orange-300 to-orange-600 text-orange-950', h: 'h-14', delay: 0 },
} as const;

/** A number that counts up from 0 when the board opens (at once with reduced motion). */
function CountUp({ to, delay = 0 }: { to: number; delay?: number }) {
  const [n, setN] = useState(to);
  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || to === 0) { setN(to); return; }
    setN(0);
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / 700));
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return <>{n}</>;
}

type Player = Board['people'][number] & { rank: number };

function Avatar({ p, size, ring }: { p: Player; size: string; ring?: string }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold text-white', avatarOf(p.name), size, ring && `ring-4 ${ring} ring-offset-2 ring-offset-card`)}>
      {initials(p.name)}
    </span>
  );
}

/** The leaderboard (owner, 26 December 2026: "make it feel like a game"): opened from "2/6 batches completed" on Approve, the
 * same for everyone on the team. The first three stand on a podium (gold in the middle, a crown on top), the rest are ranked
 * under it, and the reader's own place is pinned at the foot. Batches and questions for each, counting up as it opens. Who has
 * checked something in this round of the target; with no target, the last 7 days. Loaded again each time it opens. */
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
  const main = (p: Board['people'][number]) => (b?.unit === 'questions' ? p.questions : p.batches);
  // the same counts share a place
  const players: Player[] = (b?.people ?? []).map((p, _, all) => ({ ...p, rank: all.findIndex((x) => x.batches === p.batches && x.questions === p.questions) + 1 }));
  const podium = players.slice(0, 3);
  const rest = players.slice(3);
  const me = players.find((p) => p.me);
  // the nearest place above the reader with more than them
  const above = me ? players.slice(0, players.indexOf(me)).reverse().find((x) => main(x) > main(me)) : undefined;
  const daysLeft = b?.endsAt ? Math.max(0, Math.ceil((new Date(b.endsAt).getTime() - Date.now()) / 86_400_000)) : null;
  const chip = 'inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold tabular-nums text-background/90';
  const counts = (p: Player) => (
    <p className="text-[13px] tabular-nums text-warm-secondary" data-testid="board-counts">
      <b className="font-semibold text-foreground">{p.batches}</b> {p.batches === 1 ? 'batch' : 'batches'} · <b className="font-semibold text-foreground">{p.questions}</b> {p.questions === 1 ? 'question' : 'questions'}
    </p>
  );

  return (
    <>
      <div className="relative overflow-hidden bg-panel px-5 pb-5 pt-5 text-background sm:px-6">
        <span aria-hidden className="games-lb-spark pointer-events-none absolute inset-0" />
        <div className="relative flex items-center gap-3 pr-10">
          <span aria-hidden className="games-lb-trophy flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-lg">
            <Trophy className="size-6" />
          </span>
          <div className="flex min-w-0 flex-col">
            <DialogTitle className="text-[20px] font-semibold text-background">Leaderboard</DialogTitle>
            <DialogDescription className="text-[13px] text-background/70">
              {b ? (b.amount !== null ? `Target: ${amountOf(b.amount, b.unit)} each member` : 'Batches and questions checked in the last 7 days') : 'Who has checked the most this round.'}
            </DialogDescription>
          </div>
        </div>
        {b && (
          <div className="relative mt-4 flex flex-wrap gap-2">
            <span className={chip}><CalendarDays aria-hidden className="size-3.5" />{shortDay(b.startsAt)}{b.endsAt ? ` → ${shortDay(b.endsAt)}` : ' → today'}</span>
            {daysLeft !== null && <span className={chip}><Timer aria-hidden className="size-3.5" />{daysLeft === 0 ? 'Ends today' : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`}</span>}
            <span className={chip}><Users aria-hidden className="size-3.5" />{players.length} {players.length === 1 ? 'player' : 'players'}</span>
          </div>
        )}
      </div>

      {error ? <p className="m-5 rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>
        : b === undefined ? <p className="m-5 text-[14px] text-warm-secondary">The leaderboard needs the latest games_pending.sql to be run first.</p>
        : b === null ? <p className="px-5 py-12 text-center text-[14px] text-warm-secondary" aria-live="polite">Loading the leaderboard…</p>
        : !players.length ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-muted"><Trophy className="size-7 text-warm-meta" /></span>
            <p className="text-[16px] font-semibold text-foreground">The board is empty</p>
            <p className="text-[14px] text-warm-secondary">Nobody has checked anything yet{b.amount !== null ? ' this round' : ''}. Check a batch to take first place.</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-col">
            <ol className="flex max-h-[62dvh] flex-col overflow-y-auto" aria-label="Leaderboard">
              {/* the podium: second, first, third */}
              <li className="grid grid-cols-3 items-end gap-2 px-4 pt-6 sm:px-6" aria-label={`Top ${podium.length}`}>
                {[podium[1], podium[0], podium[2]].map((p, i) => {
                  if (!p) return <span key={`empty-${i}`} />;
                  const place = PLACES[Math.min(p.rank, 3) as 1 | 2 | 3];
                  const first = p.rank === 1;
                  return (
                    <div key={`${p.name}-${p.rank}-${i}`} data-podium={p.rank} className="flex min-w-0 flex-col items-center">
                      <div className="games-lb-pop flex min-w-0 flex-col items-center gap-1.5 pb-2" style={{ animationDelay: `${place.delay + 250}ms` }}>
                        {first && <Crown aria-hidden className="games-lb-crown size-6 fill-amber-400 text-amber-500" />}
                        <Avatar p={p} size={first ? 'size-16 text-[20px]' : 'size-12 text-[16px]'} ring={place.ring} />
                        <p className="mt-1 flex max-w-full items-center gap-1 text-[13px] font-semibold text-foreground">
                          <span className="truncate">{p.name}</span>
                        </p>
                        {p.me && <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">You</span>}
                        <p className="text-center leading-tight">
                          <b className="block text-[22px] font-semibold tabular-nums text-foreground"><CountUp to={main(p)} delay={place.delay + 250} /></b>
                          <span className="text-[12px] text-warm-secondary">{b.unit}</span>
                        </p>
                        <span className="sr-only">{`${p.batches} batches · ${p.questions} questions`}</span>
                      </div>
                      <div className={cn('games-lb-rise flex w-full items-start justify-center rounded-t-2xl pt-2 text-[22px] font-semibold shadow-inner', place.block, place.h)} style={{ animationDelay: `${place.delay}ms` }}>
                        {p.rank}
                      </div>
                    </div>
                  );
                })}
              </li>
              <li aria-hidden className="mx-4 h-2 rounded-b-xl bg-muted sm:mx-6" />
              {podium.length > 0 && (
                <li className="grid grid-cols-3 gap-2 px-4 pb-1 pt-3 text-center sm:px-6" aria-hidden>
                  {[podium[1], podium[0], podium[2]].map((p, i) => <p key={i} className="text-[13px] tabular-nums text-warm-secondary">{p && <><b className="font-semibold text-foreground">{b.unit === 'questions' ? p.batches : p.questions}</b> {b.unit === 'questions' ? (p.batches === 1 ? 'batch' : 'batches') : (p.questions === 1 ? 'question' : 'questions')}</>}</p>)}
                </li>
              )}
              {rest.map((p, i) => (
                <li key={`${p.name}-${i}`} className={cn('games-lb-row mx-2 grid grid-cols-[2rem_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-2xl px-3 py-3 sm:mx-4', p.me ? 'bg-brand-subtle ring-1 ring-brand/30' : 'odd:bg-muted/60')}
                  style={{ animationDelay: `${600 + i * 50}ms` }}>
                  <span className="text-center text-[15px] font-semibold tabular-nums text-warm-secondary">{p.rank}</span>
                  <Avatar p={p} size="size-9 text-[13px]" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
                      <span className="truncate">{p.name}</span>
                      {p.me && <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">You</span>}
                    </p>
                    {b.amount !== null && <TargetBar done={main(p)} amount={b.amount} unit={b.unit} />}
                    {counts(p)}
                  </div>
                </li>
              ))}
              <li aria-hidden className="h-3" />
            </ol>
            {/* the reader's own place, always in view */}
            {me ? (
              <div className="flex items-center gap-3 border-t border-border bg-card px-5 py-3 sm:px-6" data-testid="board-me">
                <span className="text-[13px] font-semibold text-warm-secondary">Your place</span>
                <b className="text-[18px] font-semibold tabular-nums text-foreground">#{me.rank}</b>
                <span className="ml-auto text-[13px] tabular-nums text-warm-secondary">{above ? `${main(above) - main(me)} ${main(above) - main(me) === 1 ? (b.unit === 'questions' ? 'question' : 'batch') : b.unit} behind #${above.rank}` : 'You are in the lead'}</span>
              </div>
            ) : null}
          </div>
        )}
    </>
  );
}