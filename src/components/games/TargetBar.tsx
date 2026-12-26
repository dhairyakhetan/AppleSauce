import { useEffect, useState } from 'react';
import { CalendarDays, Check, Crown, Flame, Target as TargetIcon, Trophy } from 'lucide-react';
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
        <Popup className="max-w-md gap-0 overflow-hidden rounded-3xl bg-card p-0 sm:max-w-2xl [&>button:last-of-type]:!bg-white/10 [&>button:last-of-type]:!text-white">
          <LeaderboardBody api={api} open={open} />
        </Popup>
      </Dialog>
    </>
  );
}

/** Colours for the initials, handed out in the board's order so no two people near each other share one. */
const AVATAR = ['bg-sky-600', 'bg-violet-600', 'bg-emerald-600', 'bg-rose-600', 'bg-teal-600', 'bg-indigo-600', 'bg-fuchsia-600', 'bg-cyan-700'];
const initials = (name: string) => name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/** The podium's three places: gold, silver and bronze, gold the brightest; each a tone shift inside one hue. */
const PLACES = {
  1: { medal: '#f5b301', ring: 'ring-amber-400', block: 'bg-gradient-to-b from-amber-200 to-amber-400 text-amber-950', h: 'h-24', delay: 360 },
  2: { medal: '#a8b3c2', ring: 'ring-slate-300', block: 'bg-gradient-to-b from-slate-100 to-slate-300 text-slate-800', h: 'h-16', delay: 180 },
  3: { medal: '#c98a5a', ring: 'ring-orange-300', block: 'bg-gradient-to-b from-orange-100 to-orange-300 text-orange-900', h: 'h-12', delay: 0 },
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
  return <>{n.toLocaleString('en-IN')}</>;
}

type Player = Board['people'][number] & { rank: number; colour: string };
/** "24 Dec": the day without its weekday, so the header's chips fit a phone on one line. */
const dayMonth = (iso: string) => shortDay(iso).replace(/^\S+\s/, '');

function Avatar({ p, size, medal }: { p: Player; size: string; medal?: (typeof PLACES)[1 | 2 | 3] }) {
  return (
    <span aria-hidden className="relative flex shrink-0 flex-col items-center">
      {/* the signature: a medal ribbon behind each of the first three */}
      {medal && (
        <svg viewBox="0 0 28 18" className="absolute -bottom-3 w-7" fill={medal.medal}>
          <path d="M3 0h8l4 10-5 8-2-5-5 1z" opacity="0.9" />
          <path d="M25 0h-8l-4 10 5 8 2-5 5 1z" />
        </svg>
      )}
      <span className={cn('relative flex items-center justify-center rounded-full font-semibold text-white', p.colour, size, medal && `ring-[3px] ${medal.ring} ring-offset-2 ring-offset-card`)}>
        {initials(p.name)}
      </span>
    </span>
  );
}

/** "You" beside the reader's own name, unless the name already says it. */
function YouTag({ p }: { p: Player }) {
  if (!p.me || /^you\b/i.test(p.name)) return null;
  return <span className="shrink-0 rounded-md bg-brand px-1.5 py-0.5 text-[11px] font-semibold text-white">You</span>;
}

/** The leaderboard (owner, 26 December 2026: "make it feel like a game"; batches the main number, questions under them, questions deciding the order):
 * opened from "2/6 batches completed" on Approve, the same for everyone on the team. The first three stand on a podium (gold in
 * the middle, a crown and medal ribbons), the rest are ranked under it, and how far the reader is from the next place is pinned
 * at the foot. Who has checked something in this round of the target; with no target, the last 7 days. Loaded each time it opens. */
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
  const players: Player[] = (b?.people ?? []).map((p, i, all) => ({ ...p, rank: all.findIndex((x) => x.batches === p.batches && x.questions === p.questions) + 1, colour: AVATAR[i % AVATAR.length] }));
  const podium = players.slice(0, 3);
  const rest = players.slice(3);
  const me = players.find((p) => p.me);
  // the nearest place above the reader with more questions than them (questions decide the order)
  const above = me ? players.slice(0, players.indexOf(me)).reverse().find((x) => x.questions > me.questions) : undefined;
  const daysLeft = b?.endsAt ? Math.max(0, Math.ceil((new Date(b.endsAt).getTime() - Date.now()) / 86_400_000)) : null;
  const chip = 'inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[12px] font-medium tabular-nums text-background/90';
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
  const gap = above && me ? plural(above.questions - me.questions, 'question', 'questions') : '';
  const met = (p: Player) => b?.amount != null && main(p) >= b.amount;

  return (
    <>
      <div className="bg-panel px-5 pb-5 pt-5 text-background sm:px-6">
        <div className="flex items-center gap-3 pr-10">
          <Trophy aria-hidden className="games-lb-trophy size-7 shrink-0 text-amber-400" strokeWidth={1.75} />
          <div className="flex min-w-0 flex-col">
            <DialogTitle className="text-[20px] font-semibold text-background">Leaderboard</DialogTitle>
            <DialogDescription className="text-[13px] text-background/70">
              {b?.amount === null ? 'Ranked by questions checked in the last 7 days' : 'Ranked by questions checked this round'}
            </DialogDescription>
          </div>
        </div>
        {b && (
          <div className="mt-4 flex flex-wrap gap-2">
            <span className={chip}><CalendarDays aria-hidden className="size-3.5" />{dayMonth(b.startsAt)} → {b.endsAt ? dayMonth(b.endsAt) : 'today'}{daysLeft !== null && ` · ${daysLeft === 0 ? 'ends today' : `${plural(daysLeft, 'day', 'days')} left`}`}</span>
            {b.amount !== null && <span className={chip}><TargetIcon aria-hidden className="size-3.5" />Target {amountOf(b.amount, b.unit)}</span>}
          </div>
        )}
      </div>

      {error ? <p className="m-5 rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>
        : b === undefined ? <p className="m-5 text-[14px] text-warm-secondary">The leaderboard needs the latest games_pending.sql to be run first.</p>
        : b === null ? <p className="px-5 py-12 text-center text-[14px] text-warm-secondary" aria-live="polite">Loading the leaderboard…</p>
        : !players.length ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            <Trophy aria-hidden className="size-8 text-warm-meta" strokeWidth={1.5} />
            <p className="text-[16px] font-semibold text-foreground">The board is empty</p>
            <p className="text-[14px] text-warm-secondary">Nobody has checked anything yet{b.amount !== null ? ' this round' : ''}. Check a batch to take first place.</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-col">
            <ol className="flex max-h-[62dvh] flex-col overflow-y-auto" aria-label="Leaderboard">
              <li aria-hidden className="pt-4 text-center text-[12px] font-medium text-warm-meta">Batches checked</li>
              {/* the podium: second, first, third, standing on one floor line */}
              <li className="mx-4 grid grid-cols-3 items-end gap-2 border-b-2 border-border pt-3 sm:mx-10 sm:gap-6" aria-label={`Top ${podium.length}`}>
                {[podium[1], podium[0], podium[2]].map((p, i) => {
                  if (!p) return <span key={`empty-${i}`} />;
                  const place = PLACES[Math.min(p.rank, 3) as 1 | 2 | 3];
                  const first = p.rank === 1;
                  return (
                    <div key={`${p.name}-${p.rank}-${i}`} data-podium={p.rank} className="flex min-w-0 flex-col items-center">
                      <div className="games-lb-pop flex min-w-0 max-w-full flex-col items-center pb-3" style={{ animationDelay: `${place.delay + 250}ms` }}>
                        {first && <Crown aria-hidden className="games-lb-crown mb-1 size-6 fill-amber-400 text-amber-500" />}
                        <Avatar p={p} size={first ? 'size-16 text-[20px]' : 'size-12 text-[16px]'} medal={place} />
                        <p className="mt-5 flex max-w-full items-center gap-1.5 text-[13px] font-semibold text-foreground">
                          <span className="truncate">{p.name}</span><YouTag p={p} />
                        </p>
                        <b className="mt-1 text-[24px] font-semibold leading-none tabular-nums text-foreground sm:text-[32px]"><CountUp to={p.batches} delay={place.delay + 250} />{met(p) && <Check aria-label="target met" className="ml-1 inline size-4 text-emerald-600 dark:text-emerald-400" />}</b>
                        <span className="mt-1 text-[12px] tabular-nums text-warm-secondary">{plural(p.questions, 'question', 'questions')}</span>
                        <span className="sr-only">{`${plural(p.batches, 'batch', 'batches')} · ${plural(p.questions, 'question', 'questions')}`}</span>
                      </div>
                      <div className={cn('games-lb-rise flex w-full items-start justify-center rounded-t-xl pt-2 text-[20px] font-semibold', place.block, place.h)} style={{ animationDelay: `${place.delay}ms` }}>
                        {p.rank}
                      </div>
                    </div>
                  );
                })}
              </li>
              <li aria-hidden className="h-3" />
              {rest.map((p, i) => (
                <li key={`${p.name}-${i}`} className={cn('games-lb-row mx-2 grid grid-cols-[2rem_auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-3 py-2.5 sm:mx-4', p.me ? 'bg-brand-subtle' : 'odd:bg-muted/60')}
                  style={{ animationDelay: `${600 + i * 50}ms` }}>
                  <span className="text-center text-[15px] font-semibold tabular-nums text-warm-secondary">{p.rank}</span>
                  <Avatar p={p} size="size-9 text-[13px]" />
                  <p className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
                    <span className="truncate">{p.name}</span><YouTag p={p} />
                  </p>
                  <p className="text-right text-[13px] leading-tight tabular-nums text-warm-secondary" data-testid="board-counts">
                    <b className="block text-[16px] font-semibold text-foreground">{plural(p.batches, 'batch', 'batches')}{met(p) && <Check aria-label="target met" className="ml-1 inline size-3.5 text-emerald-600 dark:text-emerald-400" />}</b>
                    {plural(p.questions, 'question', 'questions')}
                  </p>
                </li>
              ))}
              <li aria-hidden className="h-3" />
            </ol>
            {/* how far the reader is from the next place, always in view */}
            {me ? (
              <div className="flex items-center gap-2 border-t border-border bg-card px-5 py-3 text-[13px] sm:px-6" data-testid="board-me">
                <Flame aria-hidden className="size-4 text-brand" strokeWidth={1.75} />
                <span className="tabular-nums text-foreground">{above ? `${gap} to catch ${above.name}` : 'You are in the lead'}</span>
              </div>
            ) : null}
          </div>
        )}
    </>
  );
}
