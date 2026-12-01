import { useState } from 'react';
import { Check } from 'lucide-react';
import { detailsProblem } from '@/lib/games/reviewer-details';
import type { ReviewerDetails } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { btn } from './helpers';
import { Picker } from './Picker';

/*
 * "Your details": the board and grade a reviewer checks and the subjects they'd like first, which Get questions uses to
 * choose their batches. The form inside the Details popup (ApproveQuestions, which opens by itself the first time someone
 * comes after the update); kept in this browser.
 */

export function DetailsPanel({ initial, boards, grades, subjects, busy, saveLabel, onSave, onCancel }: {
  initial: ReviewerDetails | null;
  boards: string[];
  /** The grades a board has chapters for. */
  grades: (board: string) => number[];
  /** The subjects a board has at or below a grade. */
  subjects: (board: string, grade: number) => string[];
  busy: boolean;
  saveLabel: string;
  onSave: (d: ReviewerDetails) => void;
  onCancel: () => void;
}) {
  const [board, setBoard] = useState(initial?.board ?? '');
  const [grade, setGrade] = useState<number | null>(initial?.grade ?? null);
  const [picked, setPicked] = useState<string[]>(initial?.subjects ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const options = board && grade ? subjects(board, grade) : [];
  /** Only subjects the board and class have: what was saved for another class is dropped, never counted or sent. */
  const chosen = picked.filter((x) => options.includes(x));
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

  return (
    <form id="games-details" aria-label="Your details" className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const p = detailsProblem(board, grade);
        setProblem(p);
        if (!p && grade) onSave({ board, grade, subjects: chosen });
      }}>
      {/* Board and Class side by side, then the subjects as pills across the whole width */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-foreground" id="det-board">Board</span>
          <Picker id="details-board" label="Board" look="field" value={board} placeholder="Pick your board" invalid={!!problem && !board}
            options={boards.map((b) => ({ value: b, label: b }))}
            onPick={(b) => { setBoard(b); setProblem(null); if (grade && !grades(b).includes(grade)) setGrade(null); if (b !== board) setPicked([]); }} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-foreground" id="det-grade">Class</span>
          <Picker id="details-grade" label="Class" look="field" value={grade ? String(grade) : ''} placeholder={board ? 'Pick your class' : 'Pick a board first'} disabled={!board}
            invalid={!!problem && !!board && !grade}
            options={(board ? grades(board) : []).map((g) => ({ value: String(g), label: `Class ${g}` }))}
            onPick={(g) => { setGrade(Number(g)); setProblem(null); }} />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-semibold text-foreground" id="det-subjects">Subjects you would like first <span className="font-normal text-warm-secondary">(optional)</span></span>
          {chosen.length > 0 && <span className="text-[12px] font-semibold tabular-nums text-warm-secondary" aria-live="polite">{chosen.length} picked</span>}
        </div>
        {options.length ? (
          // Every pill keeps its size whether ticked or not (the tick's room is always there), so picking one, or all, never changes a row.
          <div role="group" aria-labelledby="det-subjects" className="flex max-h-[300px] flex-wrap gap-2 overflow-y-auto pr-1">
            {options.map((s) => {
              const on = chosen.includes(s);
              return (
                <button key={s} type="button" aria-pressed={on} onClick={() => toggle(s)}
                  className={cn('relative inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-full px-8 text-[13px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-press-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    on ? 'bg-foreground text-background' : 'bg-card text-warm-prose hover:text-foreground')}>
                  {s}
                  <Check className={cn('absolute right-3 top-1/2 size-3.5 -translate-y-1/2 transition-opacity duration-150', on ? 'opacity-100' : 'opacity-0')} aria-hidden />
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl bg-card px-3 py-3 text-[13px] text-warm-secondary">{board ? 'Pick your class to see the subjects.' : 'Pick your board and class to see the subjects.'}</p>
        )}
      </div>

      {problem && <p className="text-[13px] font-semibold text-destructive" role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btn('brand')} disabled={busy}>{saveLabel}</button>
        <button type="button" className={btn('quiet', 'bg-transparent shadow-none ring-1 ring-inset ring-border hover:bg-card')} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
