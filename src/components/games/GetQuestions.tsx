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
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

  return (
    <form id="games-details" aria-label="Your details" className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const p = detailsProblem(board, grade);
        setProblem(p);
        if (!p && grade) onSave({ board, grade, subjects: picked.filter((s) => options.includes(s)) });
      }}>
      {/* wide: board and grade on the left, subjects on the right, so a long list never pushes the form taller */}
      <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-foreground" id="det-board">Board</span>
            <Picker id="details-board" label="Board" look="field" value={board} placeholder="Pick your board" invalid={!!problem && !board}
              options={boards.map((b) => ({ value: b, label: b }))}
              onPick={(b) => { setBoard(b); setProblem(null); if (grade && !grades(b).includes(grade)) setGrade(null); setPicked([]); }} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-foreground" id="det-grade">Grade</span>
            <Picker id="details-grade" label="Grade" look="field" value={grade ? String(grade) : ''} placeholder={board ? 'Pick your grade' : 'Pick a board first'} disabled={!board}
              invalid={!!problem && !!board && !grade}
              options={(board ? grades(board) : []).map((g) => ({ value: String(g), label: `Class ${g}` }))}
              onPick={(g) => { setGrade(Number(g)); setProblem(null); setPicked([]); }} />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-foreground" id="det-subjects">Subjects you would like first <span className="font-normal text-warm-secondary">(optional)</span></span>
            {picked.length > 0 && <span className="text-[12px] font-semibold tabular-nums text-warm-secondary" aria-live="polite">{picked.length} picked</span>}
          </div>
          {options.length ? (
            // a fixed grid: picking one never changes a chip's size or moves the others, however many are ticked
            <div role="group" aria-labelledby="det-subjects" className="grid max-h-[320px] grid-cols-2 gap-2 overflow-y-auto pr-1">
              {options.map((s) => {
                const on = picked.includes(s);
                return (
                  <button key={s} type="button" aria-pressed={on} onClick={() => toggle(s)}
                    className={cn('flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-[13px] font-semibold leading-tight transition-[background-color,color,transform] duration-150 active:scale-press-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      on ? 'bg-panel text-background' : 'bg-card text-warm-prose hover:text-foreground')}>
                    <span className="min-w-0">{s}</span>
                    <Check className={cn('size-3.5 shrink-0 transition-opacity duration-150', on ? 'opacity-100' : 'opacity-0')} aria-hidden />
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl bg-card px-3 py-3 text-[13px] text-warm-secondary">{board ? 'Pick your grade to see the subjects.' : 'Pick your board and grade to see the subjects.'}</p>
          )}
        </div>
      </div>

      {problem && <p className="text-[13px] font-semibold text-destructive" role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btn('brand')} disabled={busy}>{saveLabel}</button>
        <button type="button" className={btn('card')} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
