import { useEffect, useRef, useState } from 'react';
import { Copy, FileText, Loader2, Paperclip, X } from 'lucide-react';
import { type Attached } from '@/lib/games/subject-files';
import { cn } from '@/lib/utils';
import { btn, plural } from './helpers';
import { ActionIcon } from './shared';

/*
 * Question files. Dragging files anywhere over Write questions blurs the page and says "Drop files here"; dropping them
 * swaps the writing and checking sections for a plain list of the files with their counts and one button to send
 * everything (see `lib/games/subject-files.ts`). Files are read on this device; nothing goes to a server but the
 * questions you send.
 */

/** Whether a drag carries files, and whether it can be .txt files (the browser only tells the type, never the name, until the drop). */
function dragKind(e: DragEvent): 'ok' | 'no' | null {
  const t = e.dataTransfer;
  if (!t || ![...t.types].includes('Files')) return null;
  const items = [...t.items].filter((i) => i.kind === 'file');
  // some systems give no type for a .txt file: then every file is allowed in, and refused by name on the drop
  return items.length && items.every((i) => i.type && i.type !== 'text/plain') ? 'no' : 'ok';
}

/**
 * The "Drop files here" cover. `on` is false when another part of the page is in front. `allowed` is false for everyone
 * but the moderator: a drop then does nothing at all (no cover, no files read), though it is still caught so the browser
 * doesn't open the file in the tab.
 */
export function DropOverlay({ on, allowed, onFiles }: { on: boolean; allowed: boolean; onFiles: (files: File[]) => void }) {
  const [kind, setKind] = useState<'ok' | 'no' | null>(null);
  const depth = useRef(0);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    if (!on) return;
    if (!allowed) {
      const quiet = (e: DragEvent) => { if (!dragKind(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; };
      addEventListener('dragenter', quiet); addEventListener('dragover', quiet); addEventListener('drop', quiet);
      return () => { removeEventListener('dragenter', quiet); removeEventListener('dragover', quiet); removeEventListener('drop', quiet); };
    }
    const enter = (e: DragEvent) => { const k = dragKind(e); if (!k) return; e.preventDefault(); depth.current += 1; setKind(k); };
    const over = (e: DragEvent) => { const k = dragKind(e); if (!k) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = k === 'ok' ? 'copy' : 'none'; };
    const leave = (e: DragEvent) => { if (!dragKind(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setKind(null); };
    const drop = (e: DragEvent) => {
      if (!dragKind(e)) return;
      e.preventDefault();
      depth.current = 0;
      setKind(null);
      latest.current([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener('dragenter', enter); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop); depth.current = 0; setKind(null); };
  }, [on, allowed]);
  if (!kind) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-foreground/20 p-4 backdrop-blur-md games-drop" role="presentation" aria-hidden>
      <div className={cn('flex h-full max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100vw-2rem)] flex-col items-center justify-center gap-3 rounded-[32px] border-[3px] border-dashed bg-card/60 text-center games-drop-box',
        kind === 'ok' ? 'border-brand-blue' : 'border-destructive')}>
        <FileText className="size-12 text-foreground" aria-hidden />
        <p className="text-2xl font-semibold text-foreground">{kind === 'ok' ? 'Drop files here' : 'Only .txt files can be dropped'}</p>
        <p className="max-w-sm px-4 text-[15px] text-warm-prose">As many files as you like, one subject each, named by its code, such as CBSE06ENG.txt.</p>
      </div>
    </div>
  );
}

/**
 * A message that stays a few seconds to be read, then its text fades away while everything below it slides up to fill the
 * space, and it removes itself (`onGone`). With reduced motion it simply goes.
 */
function Fading({ onGone, children, after = 5000 }: { onGone: () => void; children: React.ReactNode; after?: number }) {
  const [stage, setStage] = useState<'shown' | 'fading' | 'closing'>('shown');
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = [setTimeout(() => setStage('fading'), after), setTimeout(() => setStage('closing'), after + (calm ? 0 : 600)), setTimeout(() => gone.current(), after + (calm ? 0 : 1100))];
    return () => t.forEach(clearTimeout);
  }, [after]);
  return (
    <li className={cn('grid transition-[grid-template-rows] duration-500 ease-out motion-reduce:transition-none', stage === 'closing' ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]')}>
      <div className="overflow-hidden">
        <p className={cn('py-0.5 transition-opacity duration-500 ease-out motion-reduce:transition-none', stage === 'shown' ? 'opacity-100' : 'opacity-0')}>{children}</p>
      </div>
    </li>
  );
}

/** Files turned away, with why. */
export function Rejected({ items, onGone }: { items: { id: number; text: string }[]; onGone: (id: number) => void }) {
  if (!items.length) return null;
  return <ul className="flex flex-col text-[13px] text-destructive" role="alert">{items.map((r) => <Fading key={r.id} onGone={() => onGone(r.id)}>{r.text}</Fading>)}</ul>;
}

const shortIds = (ids: string[]) => (ids.length <= 4 ? ids.join(', ') : `${ids[0]} to ${ids[ids.length - 1]}`);

/** Shown from the drop until the files are read and merged with what the site has, which can take a moment for a big drop. */
export function Processing() {
  return (
    <div role="status" className="flex items-center gap-3 rounded-[24px] bg-muted px-5 py-4 text-[14px] text-foreground">
      <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
      <span><b>Reading and checking your files…</b> Questions the site already has, or a file has twice, are left out; the rest are kept.</span>
    </div>
  );
}

/** The dropped files, with what is in them and the button that sends everything. */
export function FilesPanel({ info, ignored, merging, refused, onGone, className, sending, ready, withErrors, canSend, copied, onAdd, onRemove, onClear, onCopy, onSend, children }: {
  info: Attached[]; /** Per file: questions left out because the site has them. */ ignored: number[]; merging: boolean; refused: { id: number; text: string }[]; onGone: (id: number) => void; className: string; copied: boolean;
  sending: boolean; ready: number; withErrors: number; canSend: boolean;
  onAdd: (files: File[]) => void; onRemove: (i: number) => void; onClear: () => void; onCopy: () => void; onSend: () => void;
  /** What happened on the last send. */
  children?: React.ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const subjects = new Set(info.map((a) => a.key)).size;
  const chapters = new Set(info.flatMap((a) => a.chapterIds)).size;
  const questions = info.reduce((n, a) => n + a.questions + a.repeats, 0);
  const left = ignored.reduce((n, k) => n + k, 0);
  const twice = info.reduce((n, a) => n + a.repeats, 0);
  const onSite = left - twice;
  const stat = (n: number, label: string, bad?: boolean) => (
    <div className="rounded-2xl bg-muted px-4 py-3">
      <p className={cn('text-2xl font-semibold tabular-nums', bad ? 'text-destructive' : 'text-foreground')}>{n}</p>
      <p className="text-[13px] text-warm-secondary">{label}</p>
    </div>
  );
  return (
    <section className={className} aria-labelledby="files-h">
      <h2 id="files-h" className="text-[15px] font-semibold text-foreground">Your files</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stat(info.length, info.length === 1 ? 'file' : 'files')}
        {stat(subjects, subjects === 1 ? 'subject' : 'subjects')}
        {stat(chapters, chapters === 1 ? 'chapter' : 'chapters')}
        {stat(questions - left, questions - left === 1 ? 'new question' : 'new questions')}
      </div>
      {onSite > 0 && <p className="text-[13px] text-warm-secondary">{plural(onSite, 'question')} left out: the site already has {onSite === 1 ? 'it or one like it' : 'them or ones like them'}.</p>}
      {twice > 0 && <p className="text-[13px] text-warm-secondary">{plural(twice, 'question')} left out: written twice in a file, so only the last copy is kept.</p>}

      <ul className="flex flex-col gap-2">
        {info.map((a, i) => (
          <li key={`${i}${a.name}`} className="flex items-start gap-3 rounded-2xl bg-muted p-4">
            <div className="min-w-0 flex-1 text-[14px]">
              <p className="break-words font-semibold text-foreground">
                {a.name} <span className="font-normal text-warm-secondary">{a.subject ? `${a.board} Class ${a.class} ${a.subject}` : 'No subject found'}</span>
              </p>
              <p className="text-warm-prose">
                {plural(a.chapters.length, 'chapter')}{a.onList ? ` of ${a.onList} on the list` : ''}
                {a.chapterIds.length > 0 && <>: <span className="tabular-nums">{shortIds(a.chapterIds)}</span></>}
                {' · '}{plural(a.questions, 'question')}{a.repeats ? `, ${a.repeats} written twice left out` : ''}{ignored[i] - a.repeats > 0 ? `, ${ignored[i] - a.repeats} already on the site` : ''}{a.fromMemory > 0 && <span className="text-brand-deep">{`, ${a.fromMemory} from memory, not the book`}</span>}
              </p>
              <p className={cn('text-[13px]', a.errors ? 'text-destructive' : a.notes ? 'text-brand-deep' : 'text-success-subtle-text')}>
                {a.errors || a.notes
                  ? [a.errors && plural(a.errors, 'error'), a.notes && `${plural(a.notes, 'note')} to check`].filter(Boolean).join(', ')
                  : 'No problems found'}
              </p>
              {a.warnings.map((w) => <p key={w} className="text-[13px] text-brand-deep">{w}</p>)}
            </div>
            <button type="button" aria-label={`Remove ${a.name}`} className="grid size-9 shrink-0 place-items-center rounded-full text-warm-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => onRemove(i)}><X className="size-4" aria-hidden /></button>
          </li>
        ))}
      </ul>

      <Rejected items={refused} onGone={onGone} />

      {withErrors > 0 && (
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground">
          <b>{plural(withErrors, 'question has a problem', 'questions have problems')}</b> and won't be sent. Copy the prompt, give it to the AI that wrote the files, and it will fix only those questions in the files it saved. Then drop the files here again.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn('brand')} disabled={!canSend || !ready || sending || merging} onClick={onSend}>
          {sending ? 'Sending…' : merging ? 'Checking…' : ready ? `Send all ${plural(ready, 'question')}` : 'Nothing to send'}
        </button>
        <input ref={input} type="file" accept=".txt,text/plain" multiple className="sr-only" aria-label="Add files" id="attach"
          onChange={(e) => { onAdd([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <button type="button" className={btn('card')} onClick={() => input.current?.click()}><Paperclip aria-hidden />Add files</button>
        {withErrors > 0 && <button type="button" className={btn('card')} onClick={onCopy}><ActionIcon done={copied}><Copy /></ActionIcon>Copy prompt to fix the errors</button>}
        <button type="button" className={btn('quiet')} onClick={onClear}>Remove all files</button>
      </div>
      {!canSend && <p className="text-[13px] text-warm-secondary">Loading the list of chapters. Nothing can be sent until it has loaded.</p>}
      {children}
    </section>
  );
}
