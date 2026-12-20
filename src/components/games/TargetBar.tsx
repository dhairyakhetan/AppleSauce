import { Check } from 'lucide-react';
import type { Target, TargetUnit } from '@/lib/games/rows';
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
export function MyProgress({ target, checked }: { target: Target | null | undefined; checked?: number }) {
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
  return (
    <p data-testid={member ? 'my-target' : 'my-checked'} title={title}
      className={cn('flex shrink-0 items-center gap-1 whitespace-nowrap text-[13px] tabular-nums', reached ? 'text-success-subtle-text' : 'text-warm-secondary')}>
      {reached && <Check aria-hidden className="size-3.5" />}
      <b className={cn('font-semibold', reached ? '' : 'text-foreground')}>{member ? `${target.mine}/${target.amount}` : checked!}</b>{' '}
      <span className="sr-only sm:not-sr-only">{word} completed{later ? `, starts ${shortDay(target.startsAt)}` : ''}</span>
    </p>
  );
}
