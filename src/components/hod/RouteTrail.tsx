import { Check, X } from 'lucide-react';
import { CHECKS, TRAIL_STAGES, checkShort, stageIndex, trailSentence, type CheckKey, type HodCheck, type TrailStage } from '@/lib/hod-publish';
import { cn } from '@/lib/utils';

/* The route trail on a paper row: Read, Checking by students, Needs you,
   Ready, Live, with the stop the paper is at highlighted. The words are the
   ones the pipeline page uses. The highlight is never the only signal: the
   current stop is bold, carries aria-current="step", and a hidden sentence
   says "step 3 of 5". Earlier stops get a tick. A list says its step once, above
   the cards (ListStep); the page of a single paper keeps its own. */

export function RouteTrail({ stage, className, ofList = false }: { stage: TrailStage; className?: string; ofList?: boolean }) {
  const cur = stageIndex(stage);
  // On a card the stops are lighter than the card; above a list they sit on the page itself, so they are darker than it.
  const done = ofList ? 'bg-muted text-warm-secondary' : 'bg-card text-warm-secondary';
  const later = ofList ? 'bg-muted/60 text-warm-meta' : 'bg-card/60 text-warm-meta';
  return (
    <div className={className} data-testid="route-trail" data-stage={stage}>
      <ol aria-label="Route" className="flex flex-wrap items-center gap-1">
        {TRAIL_STAGES.map((s, i) => (
          <li
            key={s.key}
            title={s.hint}
            aria-current={i === cur ? 'step' : undefined}
            data-state={i < cur ? 'done' : i === cur ? 'current' : 'later'}
            className={cn(
              'inline-flex h-[26px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-bold leading-none',
              i === cur ? 'bg-panel text-background' : i < cur ? done : later,
            )}
          >
            {i < cur ? <Check className="h-3 w-3" aria-hidden /> : null}
            {s.label}
          </li>
        ))}
      </ol>
      <p className="sr-only">{ofList ? `Every paper in this list, unless its card says otherwise. ${trailSentence(stage)}` : trailSentence(stage)}</p>
    </div>
  );
}

/** The step of a whole list, said once above it (2 Jan 2027). A card shows its own route only when it is somewhere else. */
export function ListStep({ stage }: { stage: TrailStage }) {
  return (
    <div className="mb-3" data-testid="list-step">
      <RouteTrail stage={stage} ofList />
    </div>
  );
}

/** On a card: nothing while the paper is at the list's step (or its step is not known yet), its own route when it is not. */
export function OwnStep({ stage, listStage }: { stage: TrailStage | undefined; listStage: TrailStage }) {
  return stage && stage !== listStage ? <RouteTrail stage={stage} className="mt-3" /> : null;
}

/** One check as a chip: a tick or a cross and the short name, with the result also in words. With `onPick`, a red
 *  chip is a button that takes the person to the fix (the go-live screen); without it the chip is plain text, as on
 *  the Ready list. */
export function CheckChip({ check, onPick }: { check: Pick<HodCheck, 'key' | 'ok'>; onPick?: (key: CheckKey) => void }) {
  const look = cn(
    'inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold',
    check.ok ? 'bg-mint text-foreground' : 'bg-destructive/10 text-destructive',
  );
  const inner = (
    <>
      {check.ok ? <Check className="h-3 w-3" aria-hidden /> : <X className="h-3 w-3" aria-hidden />}
      {checkShort(check.key)}
      <span className="sr-only">{check.ok ? ': passes' : ': needs fixing'}</span>
    </>
  );
  if (onPick && !check.ok) {
    return (
      <li data-check={check.key} data-ok={check.ok}>
        <button
          type="button"
          onClick={() => onPick(check.key as CheckKey)}
          className={cn(
            look,
            'min-h-11 underline decoration-dotted underline-offset-2 transition-transform duration-150 hover:bg-destructive/15 active:scale-press-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-9',
          )}
          aria-label={`${checkShort(check.key)}: needs fixing. Show me how to fix it`}
        >
          {inner}
        </button>
      </li>
    );
  }
  return (
    <li data-check={check.key} data-ok={check.ok} className={look}>
      {inner}
    </li>
  );
}

export function CheckChips({ checks, onPick }: { checks: HodCheck[]; onPick?: (key: CheckKey) => void }) {
  const byKey = new Map<string, HodCheck>(checks.map((c) => [c.key, c]));
  return (
    <ul aria-label="The four checks" className="flex flex-wrap gap-1.5" data-testid="check-chips">
      {CHECKS.map((c) => (
        <CheckChip key={c.key} check={{ key: c.key as CheckKey, ok: byKey.get(c.key)?.ok === true }} onPick={onPick} />
      ))}
    </ul>
  );
}
