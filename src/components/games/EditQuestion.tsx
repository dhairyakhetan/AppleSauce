import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { asText, blockOf, dbRefuses, doubts, format, MEMORY_NOTE } from '@/lib/games/format';
import type { BankQuestion, QuestionEdit } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { chip, FIELD } from './helpers';

/* Edit on Approve questions: a waiting question's lines (Q, A, Also, Fill, Wrong) in a box, checked as they are typed by the same
   checker as Write questions, and saved before the question is decided. Level and Source can't be changed here. */

/** The question's chapter lines, then its block, as Write questions would read them. */
const withChapter = (q: BankQuestion, block: string) => asText([{ ...q, difficulty: null, fromMemory: false }]).replace(/\n\n[\s\S]*$/, `\n\n${block}\n`);
const startText = (q: BankQuestion) => blockOf({ ...q, difficulty: null, fromMemory: false });

export function EditQuestion({ q, others, onSave, onCancel, onDraft }: {
  q: BankQuestion;
  /** The other waiting questions of its batch, for the notes that compare questions. */
  others: BankQuestion[];
  onSave: (edit: QuestionEdit) => Promise<void>;
  onCancel: () => void;
  /** Told the words the box started with and the words in it now, so the page can keep them if the batch goes back. */
  onDraft?: (start: string, text: string) => void;
}) {
  const [text, setText] = useState(() => startText(q));
  useEffect(() => { onDraft?.(startText(q), text); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps -- the words only
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const full = withChapter(q, text);
  const head = full.split('\n').length - text.split('\n').length - 1; // the chapter lines and the blank line under them
  const { rows, issues } = format(full);
  const row = rows.length === 1 ? rows[0] : null;
  // what is wrong in the question's own lines (the chapter lines are the question's and were checked when it was sent)
  const mine = issues.filter((x) => x.line >= head);
  // a red error stops Save; an amber one (such as "no Fill: line") is shown to check, as the question was sent with it
  const errors = [
    ...(rows.length > 1 ? ['Keep it to one question: only one Q: line.'] : !row ? ['Write the question on a Q: line and the answer on an A: line.'] : []),
    ...mine.filter((x) => x.level === 'error').map((x) => x.text),
  ];
  const warnings = mine.filter((x) => x.level !== 'error').map((x) => x.text);
  const refused = row && !errors.length ? dbRefuses({ ...row, chapter_id: q.chapter_id }) : null;
  const notes = row ? doubts(row, others.filter((o) => o.id !== q.id)).filter((n) => n !== MEMORY_NOTE) : [];
  const same = text.trim() === startText(q).trim();
  const can = !!row && !errors.length && !refused && !same && !busy;

  const save = () => {
    if (!row || !can) return;
    setBusy(true);
    setError('');
    onSave({ question: row.question, answer: row.answer, also: row.also, fill: row.fill, wrong_options: row.wrong_options })
      .catch((e: Error) => { setError(e.message); setBusy(false); });
  };

  return (
    <form className="mt-2 flex flex-col gap-2 rounded-2xl bg-muted p-3" aria-label="Edit question" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label htmlFor={`edit-${q.id}`} className="text-[13px] font-semibold text-foreground">Edit the question. It is checked as you type, then you approve or reject it as usual.</label>
      <textarea id={`edit-${q.id}`} rows={Math.min(10, text.split('\n').length + 2)} value={text} autoFocus spellCheck={false}
        onChange={(e) => { setText(e.target.value); setError(''); }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel(); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }}
        className={cn(FIELD, 'resize-y py-2 font-mono leading-relaxed sm:text-[14px]')} />
      {(errors.length > 0 || refused || error) && (
        <ul className="flex flex-col gap-1 rounded-xl bg-destructive/10 px-3 py-2 text-[13px] text-foreground" role="alert">
          {errors.map((t) => <li key={t}>{t}</li>)}
          {refused && <li>The database won't take this: {refused}.</li>}
          {error && <li>{error}</li>}
        </ul>
      )}
      {(warnings.length > 0 || notes.length > 0) && (
        <ul className="flex flex-col gap-1 rounded-xl bg-card px-3 py-2 text-[13px] text-warm-prose" aria-label="Still to check">
          {[...warnings, ...notes].map((t) => <li key={t}><b className="text-foreground">Please check:</b> {t}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={chip('brand')} disabled={!can}>{busy ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> Saving</> : 'Save'}</button>
        <button type="button" className={chip('card')} onClick={onCancel} disabled={busy}>Cancel</button>
        {same && <span className="text-[12px] text-warm-meta">Change something to save.</span>}
      </div>
    </form>
  );
}
