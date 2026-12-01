import { useState } from 'react';
import { Check } from 'lucide-react';
import { detailsProblem } from '@/lib/games/reviewer-details';
import type { ReviewerDetails } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { btn } from './helpers';
import { Picker } from './Picker';

/*
 * "Your details": the board and grade a reviewer checks and the subjects they'd like first, which Get questions uses to
 * choose their batches. It opens under the Details button (a `Reveal` in ApproveQuestions) and is kept in this browser.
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
    <form id="games-details" aria-label="Your details" className="mt-1 flex flex-col gap-4 rounded-[24px] bg-muted p-4 shadow-sm sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        const p = detailsProblem(board, grade);
        setProblem(p);
        if (!p && grade) onSave({ board, grade, subjects: picked.filter((s) => options.includes(s)) });
      }}>
      <div>
        <h2 className="text-[15px] font-bold text-foreground">Your details</h2>
        <p className="mt-0.5 max-w-prose text-[13px] text-warm-secondary">
          Get questions gives you batches of your board, at or below your grade, with your subjects first. Asked once and kept on this device.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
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

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-foreground" id="det-subjects">Subjects you would like first <span className="font-normal text-warm-secondary">(optional)</span></span>
        {options.length ? (
          <div role="group" aria-labelledby="det-subjects" className="flex flex-wrap gap-2">
            {options.map((s) => {
              const on = picked.includes(s);
              return (
                <button key={s} type="button" aria-pressed={on} onClick={() => toggle(s)}
                  className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-press-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    on ? 'bg-panel text-background' : 'bg-card text-warm-prose hover:text-foreground')}>
                  {on && <Check className="size-3.5" aria-hidden />}{s}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-[13px] text-warm-secondary">{board ? 'Pick your grade to see the subjects.' : 'Pick your board and grade to see the subjects.'}</p>
        )}
      </div>

      {problem && <p className="text-[13px] font-semibold text-destructive" role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btn('brand')} disabled={busy}>{saveLabel}</button>
        <button type="button" className={btn('card')} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
