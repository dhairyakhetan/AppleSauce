import { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { describeAll, FILES_MAX, joinFiles, whyNot, type Attached } from '@/lib/games/subject-files';
import type { ListChapter } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { btn, LINKISH, plural } from './helpers';

/*
 * Attach files: .txt files of questions, one subject each (named by its code), read on this device and put in the
 * Questions box as written. Nothing is sent to a server; a problem in a file is left as it is and marked in the box.
 */
export function AttachFiles({ list, onUse }: {
  list: ListChapter[] | null;
  /** Puts the files' text in the Questions box. */
  onUse: (text: string, what: string) => void;
}) {
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [refused, setRefused] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const info: Attached[] = describeAll(files, list);

  const take = async (picked: File[]) => {
    const no: string[] = [];
    const next = [...files];
    for (const f of picked) {
      const why = whyNot(f);
      if (why) no.push(why);
      else if (next.some((x) => x.name === f.name)) no.push(`${f.name}: already attached.`);
      else if (next.length >= FILES_MAX) no.push(`${f.name}: at most ${FILES_MAX} files at once.`);
      else {
        const text = await f.text();
        if (text.includes('\u0000')) no.push(`${f.name}: this doesn't look like a text file.`);
        else next.push({ name: f.name, text });
      }
    }
    setFiles(next);
    setRefused(no);
    if (input.current) input.current.value = '';
  };

  const totals = info.reduce((t, a) => ({ chapters: t.chapters + a.chapters.length, questions: t.questions + a.questions, errors: t.errors + a.errors }), { chapters: 0, questions: 0, errors: 0 });

  return (
    <div className={cn('flex flex-col gap-3 rounded-2xl bg-card p-4', over && 'ring-2 ring-focus')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); }}>
      <p className="text-[14px] text-warm-prose">
        <b className="text-foreground">Have question files?</b> Attach up to {FILES_MAX} .txt files, one subject each. They are read on this device and put in the Questions box as they are, and nothing is sent until you press Send for approval.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} id="attach" type="file" accept=".txt,text/plain" multiple className="sr-only"
          onChange={(e) => void take([...(e.target.files ?? [])])} />
        <button type="button" className={btn('quiet', 'w-fit')} onClick={() => input.current?.click()} disabled={files.length >= FILES_MAX}>
          <Paperclip aria-hidden />Attach files
        </button>
        <span className="text-[13px] text-warm-secondary">or drop them here{files.length ? ` (${files.length} of ${FILES_MAX})` : ''}</span>
      </div>

      {refused.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[13px] text-destructive" role="alert">{refused.map((r) => <li key={r}>{r}</li>)}</ul>
      )}

      {info.length > 0 && (
        <>
          <ul className="flex flex-col gap-2">
            {info.map((a) => (
              <li key={a.name} className="flex items-start gap-2 rounded-xl bg-muted p-3">
                <div className="min-w-0 flex-1 text-[14px]">
                  <p className="break-words font-semibold text-foreground">{a.name}</p>
                  <p className="text-warm-prose">
                    {a.subject ? `${a.board} Class ${a.class} ${a.subject}` : 'No subject found'}
                    {' · '}{plural(a.chapters.length, 'chapter')}{a.onList ? ` (the list has ${a.onList})` : ''}
                    {' · '}{plural(a.questions, 'question')}
                  </p>
                  <p className={cn('text-[13px]', a.errors ? 'text-destructive' : a.notes ? 'text-brand-deep' : 'text-success-subtle-text')}>
                    {a.errors || a.notes ? [a.errors && plural(a.errors, 'error'), a.notes && plural(a.notes, 'thing', 'things') + ' to check'].filter(Boolean).join(', ') + ', marked in the box once loaded' : 'No problems found'}
                  </p>
                  {a.warnings.map((w) => <p key={w} className="text-[13px] text-brand-deep">{w}</p>)}
                </div>
                <button type="button" aria-label={`Remove ${a.name}`} className={cn(LINKISH, 'grid size-9 shrink-0 place-items-center text-warm-secondary')}
                  onClick={() => setFiles(files.filter((f) => f.name !== a.name))}><X className="size-4" aria-hidden /></button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btn('card', 'w-fit')}
              onClick={() => { onUse(joinFiles(files), `${plural(files.length, 'file')} loaded`); setFiles([]); setRefused([]); }}>
              Put {files.length === 1 ? 'it' : `all ${files.length}`} in the Questions box
            </button>
            <span className="text-[13px] text-warm-secondary">{plural(totals.chapters, 'chapter')}, {plural(totals.questions, 'question')}{totals.errors ? `, ${plural(totals.errors, 'error')} left as they are` : ''}</span>
          </div>
        </>
      )}
    </div>
  );
}
