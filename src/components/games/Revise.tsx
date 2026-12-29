import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Shuffle } from 'lucide-react';
import { distinctFor, GAME_TYPES, makeGame, poolFor, seedOf, type Game, type GameType, type Item } from '@/lib/games/engine';
import { oneEach, rng } from '@/lib/games/engine/shared';
import { CHOICE } from '@/lib/games/engine/choice';
import { CROSSWORD } from '@/lib/games/engine/crossword';
import { FILL } from '@/lib/games/engine/fill';
import { MATCHING } from '@/lib/games/engine/matching';
import { WORDSEARCH } from '@/lib/games/engine/wordsearch';

import type { BankQuestion } from '@/lib/games/rows';
import { bySubject } from '@/lib/games/details';
import { cn } from '@/lib/utils';
import { GameView } from './GameView';
import { CARD, chip, GAME_NAMES, plural, useEdgeFade, useEnter, whyNot } from './helpers';
import { Picker } from './Picker';
import { SlidingPill } from './shared';

/** The most answers the small preview's crossword uses. */
const COMPACT_CROSSWORD = 8;

/* What students get: pick a class, subject and chapter, and the topics studied (all of them to start with), and play a
   short puzzle made from those questions on the device by the games engine (src/lib/games/engine), which checks every
   puzzle before it is shown. A game these topics can't make is greyed out.

   Used twice: Try the games (the approved question bank, full size) and the preview on Write questions (`written`: the
   class, subject and chapter are the ones being written, so their pickers show only when the text has more than one to
   choose from; `compact` too in the page itself: smaller). Hovering a greyed-out game's tab says what it needs, so the
   writer can fix it. */

/** What a puzzle needs to know about a question. */
export type ReviseQuestion = Pick<BankQuestion, 'id' | 'chapter_id' | 'topic_id' | 'board' | 'class' | 'subject' | 'chapter_no' | 'chapter' | 'topic_no' | 'topic' | 'question' | 'answer' | 'also' | 'fill' | 'wrong_options' | 'difficulty'>;

interface Topic { key: string; no: number | null; name: string; count: number }
interface Chapter { id: string; board: string; cls: number | null; subject: string; no: number | null; name: string; topics: Topic[]; questions: ReviseQuestion[] }

const topicKey = (q: ReviseQuestion) => q.topic_id ?? `${q.chapter_id}|${q.topic_no ?? ''}|${q.topic}`;

/** Questions grouped into chapters and their topics, by class, subject and chapter number. */
function chaptersOf(questions: ReviseQuestion[]): Chapter[] {
  const byChapter = new Map<string, ReviseQuestion[]>();
  for (const q of questions) if (q.chapter_id) byChapter.set(q.chapter_id, [...(byChapter.get(q.chapter_id) ?? []), q]);
  return [...byChapter].map(([id, qs]) => {
    const topics = new Map<string, Topic>();
    for (const q of qs) {
      const k = topicKey(q);
      const t = topics.get(k) ?? { key: k, no: q.topic_no, name: q.topic || 'Other questions', count: 0 };
      t.count++;
      topics.set(k, t);
    }
    const q0 = qs[0];
    return {
      id, questions: qs, board: q0.board, cls: q0.class, subject: q0.subject, no: q0.chapter_no, name: q0.chapter,
      topics: [...topics.values()].sort((a, b) => (a.no ?? 99) - (b.no ?? 99)),
    };
  }).sort((a, b) => (b.cls ?? 0) - (a.cls ?? 0) || bySubject(a.subject, b.subject) || (a.no ?? 0) - (b.no ?? 0)); // highest class first, so it opens there
}

/** A chapter with enough questions for at least one of the games. */
function playable(c: Chapter): boolean {
  const items = c.questions.map(itemOf);
  // fill in the blank, multiple choice and matching are made whenever there are enough questions for them; a crossword
  // or word search can still fail (answers that don't cross or fit), so with only those, one is made to be sure
  // (counting questions with different answers: a game has one question per answer)
  if ((['fill', 'choice', 'matching'] as const).some((t) => distinctFor(t, items) >= GAME_MIN[t])) return true;
  return (['crossword', 'wordsearch'] as const).some((t) => distinctFor(t, items) >= GAME_MIN[t] && !!makeGame(t, items, 1));
}
const GAME_MIN: Record<GameType, number> = { crossword: CROSSWORD.min, wordsearch: WORDSEARCH.min, matching: MATCHING.min, fill: FILL.min, choice: CHOICE.min };
const itemOf = (q: ReviseQuestion): Item => ({ id: q.id, question: q.question, answer: q.answer, also: q.also ?? [], fill: q.fill ?? null, wrong: q.wrong_options ?? [], level: q.difficulty });

export function Revise({ questions, compact = false, written = false, heading, extra, demoQuestions }: {
  questions: ReviseQuestion[];
  /** The small version, for the preview on Write questions. */
  compact?: boolean;
  /** The questions being written: no class, subject or chapter to pick unless the text has more than one. */
  written?: boolean;
  /** Shown above the pickers (the preview puts its title and buttons here). */
  heading?: ReactNode;
  /** Shown next to "New puzzle" (the preview's "Full size"). */
  extra?: (game: { chapterId: string; topics: string[] }) => ReactNode;
  /** Try the games: sample questions to play when none of `questions` has a game to play (none approved yet), said so
   * in the heading ("demo mode"). */
  demoQuestions?: ReviseQuestion[];
}) {
  // Try the games lists only the chapters with a game to play (the preview shows whatever is being written)
  const real = useMemo(() => chaptersOf(questions).filter((c) => written || playable(c)), [questions, written]);
  const demo = !written && !real.length && !!demoQuestions?.length;
  const demoChapters = useMemo(() => (demoQuestions ? chaptersOf(demoQuestions) : []), [demoQuestions]);
  const chapters = demo ? demoChapters : real;
  const uid = useId(); // the preview and Try the games can be on the page at once
  /** The chapter open, and the topics left out of it: every other topic is in, including one added later. */
  const [pick, setPickState] = useState({ chapter: '', out: [] as string[] });
  const [round, setRound] = useState(0);
  const [want, setWant] = useState<GameType | null>(null);
  /** A greyed-out game that was tapped: what it needs is said under the tabs (a hover note never shows on a phone). */
  const [asked, setAsked] = useState<GameType | null>(null);
  const setPick = (p: { chapter: string; out: string[] }) => {
    setPickState(p);
    setRound(0);
  };

  const chapter = chapters.find((c) => c.id === pick.chapter) ?? chapters[0];
  const classes = [...new Set(chapters.map((c) => c.cls))].sort((a, b) => Number(b) - Number(a)); // highest first
  const subjects = [...new Set(chapters.filter((c) => c.cls === chapter?.cls).map((c) => c.subject))];
  const inSubject = chapters.filter((c) => c.board === chapter?.board && c.cls === chapter?.cls && c.subject === chapter?.subject).sort((a, b) => (a.no ?? 0) - (b.no ?? 0));
  const boards = [...new Set(chapters.map((c) => c.board))].sort();
  const classesOn = [...new Set(chapters.filter((c) => c.board === chapter?.board).map((c) => c.cls))].sort((a, b) => Number(b) - Number(a));
  const subjectsOn = [...new Set(chapters.filter((c) => c.board === chapter?.board && c.cls === chapter?.cls).map((c) => c.subject))].sort(bySubject);
  /** The chapter closest to what is chosen now, with these details changed: the same class and subject where they exist. */
  const near = (want: { board: string; cls?: number | null; subject?: string }) => {
    const on = chapters.filter((c) => c.board === want.board && (want.cls === undefined || c.cls === want.cls) && (want.subject === undefined || c.subject === want.subject));
    return on.find((c) => c.cls === chapter?.cls && c.subject === chapter?.subject) ?? on.find((c) => c.subject === chapter?.subject) ?? on[0];
  };
  const open = (c: Chapter | undefined) => { if (c) setPick({ chapter: c.id, out: [] }); };
  const known = chapter?.topics.map((t) => t.key) ?? [];
  // every topic but the ones left out (and every topic, if that would leave none)
  const left = pick.chapter === chapter?.id ? known.filter((k) => !pick.out.includes(k)) : known;
  const chosen = left.length ? left : known;
  const chosenKey = chosen.join('\u0000');
  const items: Item[] = useMemo(
    () => (chapter?.questions ?? []).filter((q) => chosenKey.split('\u0000').includes(topicKey(q))).map(itemOf),
    [chapter, chosenKey],
  );
  const seed = seedOf(`${chapter?.id}|${chosenKey}|${round}`);
  // other questions make another puzzle, even with the same seed: the game on screen starts afresh
  const made = seedOf(items.map((i) => [i.id, i.question, i.answer, i.also?.join(';'), i.fill, i.wrong?.join(';')].join('|')).join('\n'));
  // every game these questions can make (each one already checked), so the player can switch between them
  const games = useMemo(() => {
    const out: Partial<Record<GameType, Game>> = {};
    for (const t of GAME_TYPES) {
      // the small preview's crossword uses at most a few of the answers, so it stays a size that fits beside the page
      // (New puzzle picks others); full size uses them all
      let g = null;
      const pool = compact && t === 'crossword' ? oneEach(poolFor(t, items), rng(seed)) : [];
      if (pool.length > COMPACT_CROSSWORD) {
        const few = [...pool].sort((a, b) => seedOf(`${a.id}|${seed}`) - seedOf(`${b.id}|${seed}`)).slice(0, COMPACT_CROSSWORD);
        g = makeGame(t, few, seed);
      }
      g = g ?? makeGame(t, items, seed);
      if (g) out[t] = g;
    }
    return out;
  }, [items, seed, compact]);
  const type = want && games[want] ? want : GAME_TYPES.find((t) => games[t]);
  const game = type && games[type];
  // the highlight glides to the game chosen, and a new game or puzzle fades and rises in
  const gameBox = useRef<HTMLDivElement>(null);
  useEnter(gameBox, `${type}|${seed}`);

  const tabsFade = useEdgeFade<HTMLDivElement>();
  const toggle = (k: string) => {
    const out = pick.chapter === chapter!.id ? pick.out.filter((t) => known.includes(t)) : [];
    if (chosen.includes(k)) { if (chosen.length > 1) setPick({ chapter: chapter!.id, out: [...out, k] }); }
    else setPick({ chapter: chapter!.id, out: out.filter((t) => t !== k) });
  };

  const pickField = (name: string, value: string, options: { value: string; label: string; meta?: string }[], onPick: (v: string) => void) => (
    // on a phone Board and Class share a row, Subject and Chapter get one each (their names are long)
    <div className={cn('flex min-w-0 flex-col gap-1', (name === 'Subject' || name === 'Chapter') && 'col-span-2 sm:col-span-1')} key={name}>
      <label htmlFor={`${uid}-${name}`} className={label}>{name}</label>
      <Picker id={`${uid}-${name}`} look="field" label={name} value={value} options={options} onPick={onPick} />
    </div>
  );
  const pill = cn('rounded-full font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus', compact ? 'min-h-9 px-3 text-[12px]' : 'min-h-11 md:min-h-10 px-3.5 text-[13px]');
  const label = cn('font-semibold text-warm-secondary', compact ? 'text-[11px]' : 'text-[12px]');
  // full size: white cards with a hairline (the look of every games page); the small preview sits inside Write questions'
  // white step card, so its boxes are a muted step there, and what is inside a box takes the other surface
  const box = cn('flex flex-col', compact ? 'gap-3 rounded-[20px] bg-muted p-3 sm:p-4' : cn(CARD, 'gap-4 p-4 sm:p-6'));
  const inner = compact ? 'bg-card' : 'bg-muted';

  if (!chapter) return heading ? <div className="flex flex-col gap-3">{heading}</div> : null;

  return (
    <div className={cn('flex flex-col', compact ? 'gap-3' : 'gap-4')}>
      {heading}
      <section aria-label="What are you revising?" className={box}>
        {!written && (
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[15px] font-semibold text-foreground">What are you revising?{demo && <span className="ml-1.5 font-semibold text-warm-secondary">(demo mode)</span>}</h2>
            {demo && <p className="text-[13px] text-warm-secondary">{questions.length ? "None of the approved questions make a game yet" : 'No questions are approved yet'}, so these are sample questions. Approved ones show here instead.</p>}
          </div>
        )}
        {!written ? (
          // Try the games: the same dropdowns as Write questions, listing only what has a game to play
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1.3fr_2fr]">
            {pickField('Board', chapter.board, boards.map((b) => ({ value: b, label: b })), (b) => open(near({ board: b })))}
            {pickField('Class', String(chapter.cls ?? ''), classesOn.map((n) => ({ value: String(n), label: `Class ${n}` })), (v) => open(near({ board: chapter.board, cls: Number(v) })))}
            {pickField('Subject', chapter.subject, subjectsOn.map((x) => ({ value: x, label: x })), (v) => open(near({ board: chapter.board, cls: chapter.cls, subject: v })))}
            {pickField('Chapter', chapter.id, inSubject.map((c) => ({ value: c.id, label: `${c.no ?? ''}${c.no !== null ? ': ' : ''}${c.name || 'No name yet'}`, meta: plural(c.questions.length, 'question') })), (v) => open(chapters.find((c) => c.id === v)))}
          </div>
        ) : (
          <>
        {(classes.length > 1 || subjects.length > 1) && (
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <div className="flex flex-col gap-1.5">
              <span className={label} id={`${uid}-class`}>Class</span>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby={`${uid}-class`}>
                {classes.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={n === chapter.cls} onClick={() => open(chapters.find((c) => c.cls === n && c.subject === chapter.subject) ?? chapters.find((c) => c.cls === n))}
                    className={cn(pill, n === chapter.cls ? 'bg-panel text-background' : cn(inner, 'text-warm-secondary hover:text-foreground'))}>Class {n}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className={label} id={`${uid}-subject`}>Subject</span>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby={`${uid}-subject`}>
                {subjects.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={s === chapter.subject} onClick={() => open(chapters.find((c) => c.cls === chapter.cls && c.subject === s))}
                    className={cn(pill, s === chapter.subject ? 'bg-panel text-background' : cn(inner, 'text-warm-secondary hover:text-foreground'))}>{s}</button>
                ))}
              </div>
            </div>
          </div>
        )}
        {(inSubject.length > 1) && (
          <div className="flex flex-col gap-1.5">
            <span className={label} id={`${uid}-chapter`}>Chapter</span>
            <ul className={cn('grid grid-cols-1 gap-2', compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3')} aria-labelledby={`${uid}-chapter`}>
              {inSubject.map((c) => (
                <li key={c.id}>
                  <button type="button" aria-pressed={c.id === chapter.id} onClick={() => open(c)}
                    className={cn('flex h-full w-full flex-col items-start gap-0.5 rounded-2xl text-left transition-[background-color,transform] duration-150 active:scale-press-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      compact ? 'p-3' : 'p-4',
                      c.id === chapter.id ? 'bg-panel text-background' : cn(inner, 'text-foreground'))}>
                    <span className={cn('text-[12px] font-semibold', c.id === chapter.id ? 'text-brand' : 'text-warm-meta')}>{c.no !== null ? `Chapter ${c.no}` : 'Chapter'}</span>
                    <b className={compact ? 'text-[14px]' : 'text-[15px]'}>{c.name || 'No name yet'}</b>
                    <span className={cn('text-[12px]', c.id === chapter.id ? 'text-background/70' : 'text-warm-secondary')}>{plural(c.topics.length, 'topic')} · {plural(c.questions.length, 'question')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
          </>
        )}
        <fieldset className="flex flex-col gap-1.5">
          <legend className={cn(label, 'mb-1.5')}>
            {written ? 'Topics: tap one to leave it out' : `Which topics of ${chapter.no !== null ? `Chapter ${chapter.no}` : 'this chapter'} did you study?`}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {chapter.topics.map((t) => (
              <label key={t.key} className={cn('flex cursor-pointer items-center gap-1.5 rounded-full font-semibold transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand',
                compact ? 'min-h-9 px-3 text-[12px]' : 'min-h-11 md:min-h-10 px-3.5 text-[13px]',
                chosen.includes(t.key) ? 'bg-success-subtle-bg text-success-subtle-text' : cn(inner, 'text-warm-secondary'))}>
                <input type="checkbox" className="sr-only" checked={chosen.includes(t.key)} onChange={() => toggle(t.key)} />
                {chosen.includes(t.key) && <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />}
                {t.no !== null && <b>{t.no}</b>} {t.name} <span className="font-normal opacity-90">({t.count})</span>
              </label>
            ))}
          </div>
          {chosen.length === 1 && chapter.topics.length > 1 && <p className={cn('text-warm-secondary', compact ? 'text-[11px]' : 'text-[12px]')}>At least one topic stays ticked.</p>}
        </fieldset>
      </section>

      <section aria-label="Puzzle" className={box}>
        {/* one row: the games (scrolling sideways when they don't fit, on a phone) and New puzzle beside them */}
        <div className="flex items-center justify-between gap-2">
          <div ref={tabsFade.ref} style={tabsFade.style} role="tablist" aria-label="Game" className={cn('relative flex min-w-0 shrink items-center gap-1 overflow-x-auto overscroll-x-contain rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', inner)}>
            {type && <SlidingPill active={type} className={compact ? 'bg-muted' : 'bg-card ring-1 ring-border'} />}
            {GAME_TYPES.map((t) => (
              <button key={t} type="button" role="tab" data-pill={t} aria-selected={t === type} aria-disabled={!games[t] || undefined} onClick={() => { if (games[t]) { setWant(t); setAsked(null); } else setAsked(t); }}
                title={whyNot(t, items, !!games[t]) ?? undefined}
                className={cn('relative z-[1] flex shrink-0 items-center whitespace-nowrap rounded-full font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus aria-disabled:cursor-not-allowed aria-disabled:text-warm-label aria-disabled:line-through',
                  compact ? 'h-8 px-2.5 text-[12px]' : 'h-9 px-3 text-[13px]',
                  t === type ? 'text-foreground' : 'text-warm-secondary hover:text-foreground')}>
                {GAME_NAMES[t]}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {extra?.({ chapterId: chapter.id, topics: chosen })}
            <button type="button" className={chip('card')} onClick={() => setRound((r) => r + 1)}><Shuffle aria-hidden /> New puzzle</button>
          </div>
        </div>
        <p role="status" className={cn('text-warm-secondary', compact ? 'text-[12px]' : 'text-[13px]', !(asked && !games[asked]) && 'sr-only')}>
          {asked && !games[asked] ? `${GAME_NAMES[asked]}: ${whyNot(asked, items, false)}` : ''}
        </p>
        <div ref={gameBox}>
          {game ? <GameView key={`${type}|${seed}|${made}`} game={game} compact={compact} onNext={() => setRound((r) => r + 1)} />
            : <p className="py-6 text-center text-[14px] text-warm-secondary">These topics don't have enough questions for a puzzle yet. {written ? 'Add a few more.' : 'Pick more topics.'}</p>}
        </div>
      </section>
    </div>
  );
}
