import { Fragment, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, Check, ChevronDown, Copy, Send, Trash2, X } from 'lucide-react';
import type { GamesApi, SendResult } from '@/lib/games/api';
import { bySubject, checkBoard, checkClass, checkDetail, checkSubject, DETAIL_KEYS, detailLine, LABEL, parseNumbered, readDetails, readMeta, standardDetail, writeDetail, type DetailKey } from '@/lib/games/details';
import { chaptersFor, checkList, isOpen, sameName } from '@/lib/games/catalog';
import { usableIn } from '@/lib/games/engine';
import { asText, doubts, EXAMPLE, format, lineLevels, missing, problemsByRow, visibleIssues, type Issue } from '@/lib/games/format';
import { chatbotPrompt, fixPrompt } from '@/lib/games/prompt';
import { tidyText } from '@/lib/games/tidy';
import { alreadyOnSite, chapterClash, contentProblem, describe as describeFile, describeAll, fingerprint, fixFilesPrompt, joinFiles, readDropped, siteOf } from '@/lib/games/subject-files';
import { readSentFiles, rememberSentFiles } from '@/lib/games/sent-files';
import { sentTogether, type BankQuestion, type ListChapter, type ListTopic, type Row, type SentBack } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropOverlay, FilesPanel, Rejected } from './AttachFiles';
import { GamePreview } from './GamePreview';
import { Guide } from './Guide';
import { btn, chip, copyText, day, FIELD, GAME_NAMES, lineKind, LINKISH, offerUndo, plural, useLatch } from './helpers';
import { Picker } from './Picker';
import { ActionIcon, Labelled, Reveal, RowsTable } from './shared';
import './games.css';

/* Write questions: people on the games team write questions in one format (a block per question: Q:, A:, Also:, Fill:,
   Wrong:, Level:, under detail and Topic lines), check them strictly, see a game made from them, and send them for
   approval. A question with any problem isn't sent: Send then offers to leave those out, or to copy a prompt that asks
   the chatbot to fix them. Only what writing and sending needs is on the page: no IDs, no exports. The example's
   questions can't be sent while the example is loaded. Questions sent back by an HoD show at the top, with the reason,
   and can be put back in the box to fix. */

const HINT: Record<DetailKey, string> = { board: 'CBSE', class: '10', subject: 'Science', chapter: '1: Chemical Reactions' };
/** The example's questions: they are only for trying the page, so they are never sent while the example is loaded. */
/** The most line buttons one problem shows before "and N more". */
const LINE_CHIPS = 12;
const EXAMPLE_QUESTIONS = new Set(format(EXAMPLE).rows.map((r) => r.question.toLowerCase()));
const motion = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const SECTION = 'flex flex-col gap-4 rounded-[24px] bg-muted p-4 sm:p-6';

/**
 * Runs a change that replaces the text (Try an example, Clear) and keeps `el` where it was on screen, so the page
 * doesn't jump when what is above it grows or shrinks. Measured again after each redraw for a second.
 */
function steady(el: HTMLElement | null, act: () => void) {
  const t0 = el?.getBoundingClientRect().top;
  act();
  if (!el || t0 === undefined) return;
  const settle = () => {
    const d = el.getBoundingClientRect().top - t0;
    if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' as ScrollBehavior });
  };
  requestAnimationFrame(settle);
  // parts of the page redraw a little later (they wait for typing to settle): correct after each, before it is painted
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(settle);
  ro.observe(document.body);
  const form = el.closest('form, section');
  if (form) ro.observe(form);
  window.setTimeout(() => ro.disconnect(), 1000);
}

/** Scrolls smoothly to a part of the page and moves keyboard focus there, without adding "#..." to the address. */
function scrollToEl(el: HTMLElement | null) {
  if (!el) return;
  el.scrollIntoView({ behavior: motion(), block: 'start' });
  el.focus({ preventScroll: true });
}

export interface Alerts { list?: SentBack[]; error?: string }
/** The fixed list of chapters, with their topics (no list while loading). */
export interface Catalog { list?: ListChapter[]; error?: string }

export function WriteQuestions({ api, canApprove, canAttach, alerts, onSeen, onDismiss, onRetryAlerts, onSent, catalog, onRetryCatalog }: {
  api: GamesApi;
  /** An HoD or admin, who can open Approve questions. */
  canApprove: boolean;
  /** The moderator: the only person who can drop question files on the page. For anyone else a drop does nothing. */
  canAttach: boolean;
  /** Questions sent back to this person (no list while loading). */
  alerts: Alerts;
  /** The sent-back list was opened: these are now seen. */
  onSeen: (ids: string[]) => void;
  /** Removes sent-back questions from the list for good (`gone` false puts them back: Undo). */
  onDismiss: (ids: string[], gone?: boolean) => void;
  onRetryAlerts: () => void;
  /** Questions were sent: the counts elsewhere on the page go up. */
  onSent: () => void;
  /** Questions can only be sent for a chapter and topic on this list, under its names. */
  catalog: Catalog;
  onRetryCatalog: () => void;
}) {
  const [raw, setRaw] = useState('');
  /*
   * A dropdown pick or a topic button types its new line into the box, a letter at a time, like a person (about half a
   * second; at once for anyone who asked for less motion). Lines it removes go at once. The box is read-only while it
   * types, and anything that reads the text first finishes it (`settled`), so nothing ever works on half a line.
   */
  const rawNow = useRef(raw);
  rawNow.current = raw;
  const typing = useRef<{ final: string; timer: number; done?: () => void } | null>(null);
  const [animating, setAnimating] = useState(false);
  const settled = () => {
    const a = typing.current;
    if (!a) return rawNow.current;
    clearTimeout(a.timer);
    typing.current = null;
    rawNow.current = a.final;
    setRaw(a.final);
    setAnimating(false);
    a.done?.();
    return a.final;
  };
  const typeTo = (next: string, done?: () => void) => {
    const from = settled();
    const was = new Set(from.split('\n'));
    const lines = next.split('\n');
    const typed = lines.map((l, i) => (l.trim() && !was.has(l) ? i : -1)).filter((i) => i >= 0);
    const total = typed.reduce((n, i) => n + lines[i].length, 0);
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!total || still || total > 160) { rawNow.current = next; setRaw(next); done?.(); return; }
    const step = Math.min(28, Math.max(8, 500 / total));
    let line = 0;
    let at = 0;
    const show = () => lines.map((l, i) => { const k = typed.indexOf(i); return k < 0 || k < line ? l : k > line ? '' : l.slice(0, at); }).join('\n');
    const tick = () => {
      at++;
      if (at > lines[typed[line]].length) { line++; at = 0; }
      if (line >= typed.length) { settled(); return; }
      setRaw(show());
      typing.current!.timer = window.setTimeout(tick, step * (0.6 + Math.random() * 0.8));
    };
    typing.current = { final: next, timer: 0, done };
    setAnimating(true);
    setRaw(show());
    typing.current.timer = window.setTimeout(tick, step);
  };
  useEffect(() => () => clearTimeout(typing.current?.timer), []);
  /** The text as it was last sent: leaving the page with anything else asks first, as it isn't saved. */
  const [kept, setKept] = useState('');
  const [done, setDone] = useState('');
  const [caret, setCaret] = useState(0);
  /** Bumped when the whole text is replaced (paste, example, clear), so the table plays its entrance again. */
  const [batch, setBatch] = useState(0);
  const [sent, setSent] = useState<SendResult | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [resultsInView, setResultsInView] = useState(true);
  /** The line being typed on in the Questions box, and the detail box being typed in: problems there wait until they move on. */
  const [typingLine, setTypingLine] = useState<number | null>(null);
  const [typingBox, setTypingBox] = useState<DetailKey | null>(null);
  /** The sent-back list: open or not, and the questions to point at ("See why"). */
  const [backOpen, setBackOpen] = useState(false);
  const [backFocus, setBackFocus] = useState<string[]>([]);
  /** "Copy chatbot prompt" is asking which chapter the prompt is for. */
  const [picking, setPicking] = useState(false);
  /** Send was pressed with questions that need fixing. */
  const [stopped, setStopped] = useState(false);
  const boxTimer = useRef(0);
  /** How many approved questions each chapter has (shown in the Chapter dropdown); null until loaded, or if it can't be. */
  const [bankList, setBankList] = useState<BankQuestion[] | null>(null);
  const inBank = useMemo(() => (bankList ? siteOf(bankList).counts : null), [bankList]);
  /** Counted again after each send (an HoD may have approved some since). */
  const [bankTry, setBankTry] = useState(0);
  useEffect(() => {
    api.loadQuestionBank().then(setBankList, () => setBankList(null));
  }, [api, bankTry]);
  const box = useRef<HTMLTextAreaElement>(null);
  const results = useRef<HTMLElement>(null);
  /** The list of questions on the right, which scrolls by itself (side by side only). */
  const tableBox = useRef<HTMLDivElement>(null);
  const followTimer = useRef(0);
  const backPanel = useRef<HTMLElement>(null);

  // on a phone the results are below the box: a small pill points to them while they are out of sight
  useEffect(() => {
    const el = results.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // "in view" also once scrolled past them: the button only points down, to results still below
    const io = new IntersectionObserver(([e]) => setResultsInView(e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: '0px 0px -30% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // while a pick is typing its line in, everything that reads the text (the checks, the dropdowns, the problem list)
  // reads the finished text, so a half-typed "Board: CB" never shows an error for a moment
  const settledText = animating && typing.current ? typing.current.final : raw;
  const text = useDeferredValue(settledText);
  const { rows, issues: formatIssues } = useMemo(() => format(text), [text]);
  /** Moving the cursor to another line ends "still typing" there; arriving on a line shows its problems. */
  const moveCaret = (line: number) => {
    setCaret(line);
    setTypingLine((t) => (t === line ? t : null));
  };
  const typedOn = (line: number | null) => {
    if (line !== null) setCaret(line);
    setTypingLine(line);
  };
  const details = readDetails(settledText);
  /**
   * The chapter lines the text last had: the autocorrect puts one back at the top if it is deleted (once the writer has
   * moved below the top lines). A pick, Clear or Try an example sets them; typing a new one replaces it.
   */
  const keep = useRef<Partial<Record<DetailKey, string>>>({});
  useEffect(() => { if (typing.current) return; for (const k of DETAIL_KEYS) if (details[k].trim()) keep.current[k] = details[k]; });
  const remember = (t: string) => { keep.current = { ...readDetails(t) }; return t; };
  const autoFix = (text: string, at: number | null, leave?: ReadonlySet<string>) => tidyText(text, { list: catalog.list ?? [], caret: at, keep: keep.current, leave });
  const gaps = missing(rows);
  // a chapter whose topics the list leaves open needs no Topic line
  const topicless = new Set(catalog.list?.filter(isOpen).map((c) => c.chapter_id));
  const noTopic = rows.filter((r) => !r.topic && r.topic_no === null && !(r.chapter_id && topicless.has(r.chapter_id))).length;
  const chapters = new Set(rows.map((r) => r.chapter_id ?? [r.board, r.class, r.subject, r.chapter_no, r.chapter].join('|'))).size;
  const topics = new Set(rows.filter((r) => r.topic || r.topic_no !== null).map((r) => [r.chapter_id, r.board, r.class, r.subject, r.chapter_no, r.chapter, r.topic_no, r.topic].join('|'))).size;

  // one note per count, so "no board, class or subject" is one line rather than three
  const have = (n: number) => plural(n, 'question has', 'questions have');
  const byCount = new Map<number, string[]>();
  for (const [k, what] of [['board', 'board'], ['class', 'class'], ['subject', 'subject'], ['chapter', 'chapter number']] as const) {
    if (gaps[k]) byCount.set(gaps[k], [...(byCount.get(gaps[k]) ?? []), what]);
  }
  const notes = [
    ...[...byCount].map(([n, what]) => `${have(n)} no ${what.length > 1 ? `${what.slice(0, -1).join(', ')} or ${what[what.length - 1]}` : what[0]}. Fill in the boxes above.`),
    noTopic > 0 && `${have(noTopic)} no topic. Add a line such as "Topic 1: Name" above them.`,
  ].filter(Boolean) as string[];

  /** Shows a check mark on a button for a moment after its action worked. */
  const flash = (what: string) => {
    setDone(what);
    setTimeout(() => setDone((c) => (c === what ? '' : c)), 1800);
  };
  const copy = async (what: string, value: string) => { if (await copyText(value)) flash(what); };

  /**
   * "Try an example" was pressed and its text is still here. Its questions are only for trying the page, so they aren't
   * sent; once the text is emptied, pasted over or replaced, the same questions are the person's own (a chatbot's reply
   * often has them).
   */
  const [example, setExample] = useState(false);
  useEffect(() => { if (!raw.trim()) setExample(false); }, [raw]);
  const fromExample = (r: Row) => example && EXAMPLE_QUESTIONS.has(r.question.toLowerCase());
  /** Your own questions (not the example's), and those of them the list rules out: they can't be sent. */
  const own = rows.filter((r) => !fromExample(r));
  const listCheck = useMemo(() => (catalog.list ? checkList(text, own, catalog.list) : null),
    // `own` is a new array each render; it changes only with the text and the example
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, example, catalog.list]);
  const all = useMemo(() => (listCheck?.issues.length ? [...formatIssues, ...listCheck.issues].sort((a, b) => a.line - b.line) : formatIssues), [formatIssues, listCheck]);
  const issues = useMemo(() => visibleIssues(all, { caret: typingLine, line: typingBox && detailLine(raw, typingBox) }, rows),
    [all, typingLine, typingBox, raw, rows]);
  const errors = issues.filter((x) => x.level === 'error').length;
  const toFix = issues.length;
  /** The problems to fix, one entry per message: the same problem on several lines is listed once, with every line it
   * is on (in order of the first one). */
  const byProblem = useMemo(() => {
    const m = new Map<string, { level: Issue['level']; text: string; lines: number[] }>();
    for (const x of issues) {
      const k = `${x.level}\u0000${x.text}`;
      const g = m.get(k) ?? { level: x.level, text: x.text, lines: [] };
      if (!g.lines.includes(x.line)) g.lines.push(x.line);
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, lines: g.lines.sort((a, b) => a - b) })).sort((a, b) => a.lines[0] - b.lines[0] || (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1));
  }, [issues]);

  /**
   * Which questions need fixing, from every problem (shown or still waiting for the cursor to move on): a problem on its
   * own lines or on a detail line it is under, a detail missing, or the list ruling it out. Red if any is an error.
   */
  const problems = useMemo(() => problemsByRow(rows, all), [rows, all]);
  const status = (r: Row, i: number): 'error' | 'warn' | undefined => {
    const xs = problems.byRow.get(i) ?? [];
    if (xs.some((x) => x.level === 'error') || !r.chapter_id || !r.chapter || listCheck?.blocked.has(r.line)) return 'error';
    return xs.length ? 'warn' : undefined;
  };
  /** The preview plays every question without an error of its own (one missing its chapter details still plays). */
  const playable = useMemo(
    () => rows.filter((r) => !all.some((x) => x.level === 'error' && x.line >= r.line && x.line <= (r.end ?? r.line))),
    [rows, all],
  );

  /** Replacing all the text can always be undone for a few seconds, so there is no "are you sure?". */
  const replaceAll = (next: string, what: string, isExample = false) => {
    const before = raw;
    const wasExample = example;
    if (before.trim() && before !== next) {
      offerUndo(what, () => {
        setRaw(remember(before)); // and its own chapter lines, so the autocorrect never puts the replaced text's back
        setExample(wasExample);
        setBatch((b) => b + 1);
        box.current?.focus({ preventScroll: true });
      });
    }
    setRaw(remember(next));
    setExample(isExample);
    setBatch((b) => b + 1);
  };

  /** Clear and "Start a new batch" empty the questions but keep the chapter lines, ready for the next ones. */
  const headOf = (t: string) => {
    const d = readDetails(t);
    const head = DETAIL_KEYS.reduce((acc, k) => (d[k].trim() ? writeDetail(acc, k, d[k]) : acc), '');
    return head.trim() ? `${head.trimEnd()}\n\n` : '';
  };
  const clearAll = () => replaceAll(headOf(raw), 'Cleared');
  /** "Try an example" over questions of your own asks first. */
  const [askExample, setAskExample] = useState(false);
  const exampleBtn = useRef<HTMLButtonElement>(null);
  const loadExample = () => { setAskExample(false); steady(exampleBtn.current, () => replaceAll(EXAMPLE, 'Example loaded', true)); };

  /** "Fix it" on a sent-back question: it goes in the Questions box with its details (the text before it can be had back with Undo). */
  const fix = (as: SentBack[]) => {
    replaceAll(asText(as), as.length === 1 ? 'Question loaded' : `${as.length} questions loaded`);
    setSent(null);
    box.current?.scrollIntoView({ behavior: motion(), block: 'center' });
    box.current?.focus({ preventScroll: true });
  };

  /** The questions that can be sent as they are (not the example's), and those that need fixing first. Nothing can be
   * sent until the list has loaded. */
  const examples = rows.filter(fromExample).length;
  const mine = rows.map((r, i) => ({ r, i })).filter(({ r }) => !fromExample(r));
  const sendable = listCheck ? mine.filter(({ r, i }) => !status(r, i)).map(({ r }) => r) : [];
  const broken = mine.filter(({ r, i }) => status(r, i));
  const stray = problems.general.filter((x) => x.level === 'error');
  const ready = sendable.length;
  const stoppedSays = useLatch(stopped ? { broken: broken.length, mine: mine.length, stray: stray.length, ready } : null);
  // the text lives only on this page: closing or reloading it with questions not yet sent asks first
  const unsaved = own.length > 0 && raw !== kept;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [unsaved]);
  const send = async (these: Row[], text = raw): Promise<boolean> => {
    setSending(true);
    setSent(null);
    setSendError('');
    setLeftOut(0);
    try {
      const result = await api.sendBatch(these);
      setSent(result);
      // a sent-back question removed with the cross comes back only when it is sent again unchanged
      if (result.sentBackIds.length) onDismiss(result.sentBackIds, false);
      setKept(text);
      if (result.sent) { flash('send'); onSent(); setBankTry((n) => n + 1); }
      return true;
    } catch (e) {
      setSendError((e as Error).message);
      return false;
    } finally {
      setSending(false);
    }
  };
  /** Question files dropped on the page: their text is the Questions box's text (as written), and while any are here the
   * page shows them instead of the writing and checking sections. */
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  /** After dropped files were sent: how many questions with a problem were left out (they stay in the files on the person's computer). */
  const [leftOut, setLeftOut] = useState(0);
  /** Files turned away, each with its reason; they fade out by themselves (`Rejected`). */
  const [refused, setRefused] = useState<{ id: number; text: string }[]>([]);
  const refusals = useRef(0);
  const refuse = (texts: string[]) => setRefused((r) => [...r, ...texts.map((text) => ({ id: ++refusals.current, text }))]);
  const takeFiles = async (picked: File[]) => {
    if (!canAttach) return; // only the moderator's drop does anything
    const { next, refused: no } = await readDropped(picked, files);
    // No limit on how many. Each new file is turned away, quickest checks first, if it was sent from here unchanged
    // (one short code compared), has no chapter or question or a name that isn't its chapters' code, has nothing new for
    // the site (the chapters' counts are compared first, and only chapters with the same count question by question),
    // or holds a chapter another attached file already holds.
    const site = bankList ? siteOf(bankList) : null;
    const sentBefore = readSentFiles();
    const keep = files.slice();
    const holders = new Map<string, string>();
    for (const a of fileInfo) for (const id of a.chapterIds) holders.set(id, a.name);
    for (const f of next) {
      if (files.includes(f)) continue; // already here
      if (sentBefore[f.name] && sentBefore[f.name] === fingerprint(f.text)) { no.push(`${f.name}: already sent. It is exactly the file you sent before, so it was left out.`); continue; }
      const a = describeFile(f.name, f.text, catalog.list ?? null);
      const bad = contentProblem(a);
      if (bad) { no.push(bad); continue; }
      if (site && alreadyOnSite(a, site)) { no.push(`${f.name}: already on the site. Its ${plural(a.questions, 'question')} in ${plural(a.chapterIds.length, 'chapter')} are exactly what the site has, so it was left out.`); continue; }
      const clash = chapterClash(a, holders);
      if (clash) { no.push(`${f.name}: chapter ${clash.chapter} is already in ${clash.file}, so it was left out.`); continue; }
      const at = keep.findIndex((x) => x.name === f.name);
      if (at >= 0) { for (const [id, name] of holders) if (name === f.name) holders.delete(id); keep[at] = f; } else keep.push(f);
      for (const id of a.chapterIds) holders.set(id, f.name);
    }
    if (no.length) refuse(no);
    if (keep.length !== files.length || keep.some((f, i) => f !== files[i])) { setFiles(keep); replaceAll(joinFiles(keep), `${plural(keep.length, 'file')} loaded`); }
  };
  const dropFile = (i: number) => {
    const next = files.filter((_, k) => k !== i);
    setFiles(next);
    replaceAll(next.length ? joinFiles(next) : '', next.length ? 'File removed' : 'Files removed');
  };
  const fileInfo = useMemo(() => describeAll(files, catalog.list ?? null), [files, catalog.list]);
  /** Dropped files are sent whole: every question without an error goes, the rest stay as written for the box. */
  const sendFiles = async () => {
    const skipped = broken.length;
    if (!(await send(sendable))) return; // a failed send keeps the files here, to try again
    rememberSentFiles(files.map((f) => ({ name: f.name, code: fingerprint(f.text) }))); // the same file dropped again is turned away at once
    // sent: the files are removed and the page goes back to Write questions, with the result under Send for approval
    setFiles([]);
    setRefused([]);
    setRaw(remember(''));
    setExample(false);
    setBatch((b) => b + 1);
    setLeftOut(skipped);
    scrollTo({ top: 0, behavior: motion() });
  };
  /** Send: straight away when nothing needs fixing; otherwise the questions that do are named first. */
  const trySend = () => {
    if (broken.length || stray.length) setStopped(true);
    else void send(sendable);
  };
  /** "Remove those questions and send": they leave the box (Undo brings them back), and the rest are sent. */
  const removeAndSend = () => {
    const drop = new Set<number>();
    for (const { r } of broken) for (let n = r.line; n <= (r.end ?? r.line); n++) drop.add(n);
    for (const x of stray) drop.add(x.line);
    const next = raw.split('\n').filter((_, k) => !drop.has(k + 1)).join('\n').replace(/\n{3,}/g, '\n\n');
    replaceAll(next, `Removed ${plural(broken.length, 'question')}`, example);
    setStopped(false);
    void send(sendable, next);
  };
  /** "See why": opens the sent-back list at these questions. */
  const seeWhy = (ids: string[]) => {
    setBackOpen(true);
    setBackFocus(ids);
    requestAnimationFrame(() => scrollToEl(backPanel.current));
  };

  // the chapter chosen in the boxes, when it is on the list as written there
  const listed = catalog.list ? chaptersFor(catalog.list, details.board, details.class, details.subject) : [];
  const typed = parseNumbered(details.chapter, 'chapter');
  const chosen = listed.find((c) => c.chapter_no === typed.no && sameName(c.name, typed.name));
  const listHasNone = !!catalog.list && !listed.length && !!checkBoard(details.board).code && checkClass(details.class).value !== null && !!checkSubject(details.subject).code;
  /** The chatbot prompt is made for one chapter: the one in the boxes, when it is on the list and the example's
   * questions aren't in the box; otherwise the button asks which. */
  const promptChapter = examples ? undefined : chosen;
  const copyPrompt = (ch: ListChapter) => copy('prompt', chatbotPrompt(ch));

  /** A topic chip. When the topic the cursor is under has no questions yet, its Topic line is swapped for this one;
   * otherwise this Topic line goes after the line the cursor is on (or replaces it when it is empty). Either way the
   * cursor moves to the line after it, ready for the first question. */
  const addTopic = (t: ListTopic) => {
    const lines = settled().split('\n');
    const topicLine = `Topic ${t.topic_no}: ${t.name}`;
    const cur = caret >= 1 && caret <= lines.length ? caret - 1 : lines.length - 1;
    // the Topic line the cursor is under (none once a Chapter line is passed), and whether a question follows it
    let top = -1;
    for (let i = cur; i >= 0; i--) {
      const m = readMeta(lines[i]);
      if (m?.key === 'topic') { top = i; break; }
      if (m?.key === 'chapter') break;
    }
    let hasQuestions = false;
    for (let i = top + 1; top >= 0 && i < lines.length; i++) {
      const m = readMeta(lines[i]);
      if (m?.key === 'topic' || m?.key === 'chapter') break;
      if (!m && lines[i].trim()) { hasQuestions = true; break; }
    }
    let at: number;
    if (top >= 0 && !hasQuestions) {
      at = top;
      lines[at] = topicLine;
    } else {
      at = lines[cur]?.trim() ? cur + 1 : cur;
      lines.splice(at, lines[at]?.trim() === '' ? 1 : 0, topicLine);
    }
    if (at === lines.length - 1) lines.push('');
    const next = lines.join('\n');
    const pos = lines.slice(0, at + 1).join('\n').length + 1;
    typeTo(next, () => requestAnimationFrame(() => {
      const ta = box.current;
      if (!ta) return;
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(pos, pos);
      moveCaret(at + 2);
    }));
  };

  /**
   * The Questions box was scrolled: a moment after it stops, the list on the right glides to the question at the top of
   * the box (the one that line is in, or the next one). Only when the two sit side by side; on a phone they are one
   * above the other, and moving the page would only get in the way.
   */
  const followBox = (line: number) => {
    clearTimeout(followTimer.current);
    followTimer.current = window.setTimeout(() => {
      const list = tableBox.current;
      if (!list || !matchMedia('(min-width: 1024px)').matches || list.scrollHeight <= list.clientHeight) return;
      const target = rows.find((r) => (r.end ?? r.line) >= line) ?? rows[rows.length - 1];
      const el = target && list.querySelector<HTMLElement>(`[data-line="${target.line}"]`);
      if (!el) return;
      const top = list.scrollTop + el.getBoundingClientRect().top - list.getBoundingClientRect().top - 12;
      list.scrollTo({ top: Math.max(0, top), behavior: motion() });
    }, 700);
  };
  useEffect(() => () => clearTimeout(followTimer.current), []);

  /** Selects a line of the Questions box, so a reported problem can be fixed in place. */
  const goTo = (line: number) => {
    const ta = box.current;
    if (!ta) return;
    const lines = ta.value.split('\n');
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    ta.scrollIntoView({ behavior: motion(), block: 'center' });
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    /*
     * The whole question in the middle of the box, measured on the copy behind it (it wraps exactly as the box does):
     * a line number alone can't say where a line is once long lines wrap. A question taller than the box starts near
     * its top, with the problem line in view.
     */
    const copy = ta.parentElement?.querySelector<HTMLElement>('.games-backdrop-in');
    const at = (n: number) => copy?.querySelector<HTMLElement>(`[data-l="${n}"]`);
    const q = rows.find((x) => line >= x.line && line <= (x.end ?? x.line));
    const first = at(q?.line ?? line);
    const last = at(q?.end ?? line);
    const here = at(line);
    if (copy && first && last && here) {
      const base = copy.getBoundingClientRect().top;
      const top = first.getBoundingClientRect().top - base;
      const bottom = last.getBoundingClientRect().bottom - base;
      const view = ta.clientHeight;
      ta.scrollTop = Math.max(0, bottom - top <= view - 48 ? (top + bottom) / 2 - view / 2 : here.getBoundingClientRect().top - base - view / 3);
    } else {
      ta.scrollTop = Math.max(0, (line - 3) * (parseFloat(getComputedStyle(ta).lineHeight) || 24));
    }
    moveCaret(line);
  };

  // ---- the four detail boxes as dropdowns of what is on the list of chapters
  const list = catalog.list ?? [];
  const lists = list.length > 0;
  const boardName = checkBoard(details.board).name;
  const classNo = checkClass(details.class).value;
  const subjectName = checkSubject(details.subject).name;
  const boardsOn = [...new Set(list.map((c) => c.board))].sort();
  const boardOk = boardsOn.includes(boardName);
  const classesOn = boardOk ? [...new Set(list.filter((c) => c.board === boardName).map((c) => c.class))].sort((a, b) => b - a) : []; // highest first
  const classOk = classNo !== null && classesOn.includes(classNo);
  const subjectsOn = classOk ? [...new Set(list.filter((c) => c.board === boardName && c.class === classNo).map((c) => c.subject))].sort(bySubject) : [];
  const subjectOk = subjectsOn.includes(subjectName);

  /** A pick goes into the text; the boxes after it that no longer fit (another board's class, say) are emptied. */
  const pickText = (r: string, k: DetailKey, v: string) => {
    let t = k === 'chapter'
      ? writeDetail(r, 'chapter', (() => { const c = listed.find((x) => String(x.chapter_no) === v); return c ? `${c.chapter_no}: ${c.name}` : ''; })())
      : writeDetail(r, k, v);
    if (k === 'chapter') return t;
    const fits = (d: Record<DetailKey, string>, upTo: 'class' | 'subject') => list.some((c) => c.board === checkBoard(d.board).name
      && c.class === checkClass(d.class).value && (upTo === 'class' || c.subject === checkSubject(d.subject).name));
    let d = readDetails(t);
    if (k === 'board' && d.class && !fits(d, 'class')) t = writeDetail(t, 'class', '');
    d = readDetails(t);
    if (d.subject && !fits(d, 'subject')) t = writeDetail(t, 'subject', '');
    d = readDetails(t);
    const typedCh = parseNumbered(d.chapter, 'chapter');
    // a chapter on the list for the new pick stays, also one written with its number only ("Chapter 4")
    if (d.chapter && !chaptersFor(list, d.board, d.class, d.subject).some((c) => c.chapter_no === typedCh.no && (!typedCh.name || sameName(c.name, typedCh.name)))) t = writeDetail(t, 'chapter', '');
    return t;
  };

  /**
   * A pick that changes a detail already set (another chapter, say) when the box has questions of the writer's own asks
   * whether to clear them; the example's questions, or none, are cleared without asking.
   */
  const [askChange, setAskChange] = useState<{ k: DetailKey; v: string } | null>(null);
  const shownChange = useLatch(askChange);
  // the example and the errors popups also keep their words as they close (replacing or removing changes them at once)
  const exampleSays = useLatch(askExample ? own.length : null);
  // what it says, as it was when it asked (Clear empties the box while the popup is still closing)
  const changeSays = useLatch(askChange ? { n: own.length, chapter: details.chapter.trim() } : null);
  const applyPick = (k: DetailKey, v: string, clear: boolean) => {
    setAskChange(null);
    const now = settled();
    if (clear && headOf(now).trim() !== now.trim()) {
      const head = headOf(now);
      replaceAll(head, example ? 'Example cleared' : 'Questions cleared');
      rawNow.current = head;
      typeTo(remember(pickText(head, k, v)));
      return;
    }
    typeTo(remember(pickText(now, k, v)));
  };
  const pickDetail = (k: DetailKey, v: string) => {
    const now = settled();
    const next = pickText(now, k, v);
    if (next === now) return;
    const changing = !!readDetails(now)[k].trim() && readDetails(next)[k] !== readDetails(now)[k];
    if (!changing || !rows.length) { applyPick(k, v, false); return; }
    if (own.length) setAskChange({ k, v });
    else applyPick(k, v, true);
  };

  /** One dropdown. `needs`: the box to fill in first (it says so, and on hover), or null when it can be used. */
  const listField = (k: DetailKey, options: { value: string; label: string; meta?: string; tone?: 'good' }[], value: string, needs: string | null, wide?: string) => {
    const off = !needs && !!details[k].trim() && !value; // something in the text that isn't on the list
    const problem = off ? (checkDetail(k, details[k]) ?? { level: 'warn' as const, text: `"${details[k]}" isn't on the list of chapters.` }) : undefined;
    return (
      <div className={cn('flex flex-col gap-1', wide)} key={k}>
        <label htmlFor={`d-${k}`} className="text-[12px] font-semibold text-warm-secondary">{LABEL[k]}</label>
        <div title={needs ? `Select ${needs} first` : undefined} className={needs ? 'cursor-not-allowed' : undefined}>
          <Picker id={`d-${k}`} look="field" label={LABEL[k]} value={value} options={options} disabled={!!needs} invalid={off}
            placeholder={off ? `${details[k]} (not on the list)` : 'Choose'}
            onPick={(v) => pickDetail(k, v)} />
        </div>
        {problem && <span className={cn('text-[12px]', problem.level === 'error' ? 'text-destructive' : 'text-brand-deep')}>{problem.text}</span>}
      </div>
    );
  };

  const sentNote = sent && (
            <p className={cn('animate-fade-slide-up rounded-2xl px-4 py-3 text-[14px] text-foreground', sent.sent ? 'bg-mint' : 'bg-brand-subtle')}>
              {sent.sent ? <>Sent {plural(sent.sent, 'question')} for approval. </> : 'Nothing new to send. '}
              {sent.already > 0 && <>{plural(sent.already, 'question was', 'questions were')} already sent, so {sent.already === 1 ? 'it was' : 'they were'} skipped. </>}
              {sent.sentBack > 0 && <>{plural(sent.sentBack, 'question was', 'questions were')} sent back to you before and {sent.sentBack === 1 ? "hasn't" : "haven't"} changed, so {sent.sentBack === 1 ? "it wasn't" : "they weren't"} sent again. <button type="button" className={LINKISH} onClick={() => seeWhy(sent.sentBackIds)}>See why</button> </>}
              {canApprove && sent.sent > 0 && <Link className={LINKISH} to="/games/approve">Open Approve questions</Link>}
            </p>
  );

  return (
    <div className="flex flex-col gap-4">

      <SentBackPanel panelRef={backPanel} alerts={alerts} open={backOpen} setOpen={setBackOpen} focus={backFocus} onSeen={onSeen} onDismiss={onDismiss} onRetry={onRetryAlerts} onFix={fix} />

      <DropOverlay on allowed={canAttach} onFiles={(f) => void takeFiles(f)} />
      {files.length > 0 ? (
        <FilesPanel className={SECTION} info={fileInfo} refused={refused} onGone={(id) => setRefused((r) => r.filter((x) => x.id !== id))}
          sending={sending} ready={ready} withErrors={broken.length} canSend={!!listCheck} copied={done === 'files'}
          onAdd={(f) => void takeFiles(f)} onRemove={dropFile} onSend={() => void sendFiles()}
          onClear={() => { setFiles([]); replaceAll('', 'Files removed'); setSent(null); }}
          onCopy={() => void copy('files', fixFilesPrompt(fileInfo))}>
          {sendError && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">Couldn't send: {sendError}</p>}
          {sentNote}
        </FilesPanel>
      ) : <Rejected items={refused} onGone={(id) => setRefused((r) => r.filter((x) => x.id !== id))} />}

      <div className={cn('grid grid-cols-1 items-start gap-4 lg:grid-cols-2', files.length > 0 && 'hidden')}>
        <section className={SECTION} aria-labelledby="in-h">
          <h2 id="in-h" className="text-[15px] font-bold text-foreground">1. Write</h2>
          {/* Chapter gets a row of its own: its names are long. With the list of chapters loaded, the four are dropdowns of
              what is on it, each waiting for the one before; without it, boxes to type in. */}
          {lists ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {listField('board', boardsOn.map((b) => ({ value: b, label: b })), boardOk ? boardName : '', null)}
              {listField('class', classesOn.map((n) => ({ value: String(n), label: String(n) })), classOk ? String(classNo) : '', boardOk ? null : 'Board')}
              {listField('subject', subjectsOn.map((x) => ({ value: x, label: x })), subjectOk ? subjectName : '', !boardOk ? 'Board' : !classOk ? 'Class' : null, 'col-span-2 sm:col-span-1')}
              {listField('chapter', listed.map((c) => {
                const n = inBank?.get(c.chapter_id) ?? 0;
                return { value: String(c.chapter_no), label: `${c.chapter_no}: ${c.name}`, meta: inBank ? (n ? `${n} approved` : 'No questions yet') : undefined, tone: n ? 'good' as const : undefined };
              }), chosen ? String(chosen.chapter_no) : '', !boardOk ? 'Board' : !classOk ? 'Class' : !subjectOk ? 'Subject' : null, 'col-span-full')}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {DETAIL_KEYS.map((k) => {
                const problem = typingBox === k ? undefined : k === 'chapter' && listHasNone
                  ? { level: 'warn' as const, text: `The list has no chapters for this board, class and subject yet.` }
                  : checkDetail(k, details[k]);
                if (k === 'chapter' && listed.length) {
                  return (
                    <div className="col-span-full flex flex-col gap-1" key={k}>
                      <label htmlFor="d-chapter" className="text-[12px] font-semibold text-warm-secondary">{LABEL[k]}</label>
                      <Picker id="d-chapter" look="field" label={LABEL[k]} value={chosen ? String(chosen.chapter_no) : ''} invalid={!!details.chapter && !chosen}
                        placeholder={details.chapter && !chosen ? `${details.chapter} (not on the list)` : 'Choose a chapter'}
                        options={listed.map((c) => ({ value: String(c.chapter_no), label: `${c.chapter_no}: ${c.name}` }))}
                        onPick={(v) => {
                          const c = listed.find((x) => String(x.chapter_no) === v);
                          setRaw((r) => writeDetail(r, 'chapter', c ? `${c.chapter_no}: ${c.name}` : ''));
                        }} />
                    </div>
                  );
                }
                return (
                  <div className={cn('flex flex-col gap-1', k === 'subject' && 'col-span-2 sm:col-span-1', k === 'chapter' && 'col-span-full')} key={k}>
                    <label htmlFor={`d-${k}`} className="text-[12px] font-semibold text-warm-secondary">{LABEL[k]}</label>
                    <input id={`d-${k}`} type="text" value={details[k]} placeholder={`e.g. ${HINT[k]}`} autoComplete="off"
                      className={cn(FIELD, 'h-11', problem?.level === 'error' && 'ring-2 ring-destructive', problem?.level === 'warn' && 'ring-2 ring-brand')}
                      aria-invalid={problem?.level === 'error'} aria-describedby={problem ? `d-${k}-msg` : undefined}
                      onChange={(e) => {
                        const v = e.target.value;
                        keep.current[k] = v;
                        setRaw((r) => writeDetail(r, k, v));
                        // a box's warning waits until it is left, or until typing pauses
                        setTypingBox(k);
                        clearTimeout(boxTimer.current);
                        boxTimer.current = window.setTimeout(() => setTypingBox(null), 1500);
                      }}
                      onBlur={(e) => {
                        clearTimeout(boxTimer.current);
                        setTypingBox(null);
                        const std = standardDetail(k, e.target.value);
                        if (std !== e.target.value) setRaw((r) => writeDetail(r, k, std));
                      }} />
                    {problem && <span id={`d-${k}-msg`} className={cn('text-[12px]', problem.level === 'error' ? 'text-destructive' : 'text-brand-deep')}>{problem.text}</span>}
                  </div>
                );
              })}
            </div>
          )}
          {chosen && (chosen.topics.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-[12px] font-semibold text-warm-secondary">Add a topic</p>
              <div className="flex flex-wrap gap-2">
                {chosen.topics.map((t) => {
                  const n = own.filter((q) => q.chapter_id === chosen.chapter_id && q.topic_no === t.topic_no).length;
                  return (
                    <button key={t.topic_id} type="button" className={cn(chip('card'), n > 0 && 'text-success-subtle-text')} onClick={() => addTopic(t)}
                      title={n ? `${plural(n, 'question')} written under this topic. Click to add its Topic line again.` : undefined}>
                      {n > 0 && <Check aria-hidden />}Topic {t.topic_no}: {t.name}{n > 0 && <span className="font-normal">({n})</span>}
                    </button>
                  );
                })}
              </div>
              {isOpen(chosen) && <p className="text-[13px] text-warm-secondary">These topics are already in use. For a new one, write a line such as "Topic {Math.max(...chosen.topics.map((t) => t.topic_no)) + 1}: Name" above its questions.</p>}
            </div>
          ) : <p className="text-[13px] text-warm-secondary">This chapter's topics aren't fixed: write a line such as "Topic 1: Name" above each part's questions, or write them straight under the chapter.</p>)}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="q" className="text-[12px] font-semibold text-warm-secondary">Questions</label>
            <Editor value={raw} hidden={files.length > 0} readOnly={animating} onChange={(t) => { if (!t.trim()) keep.current = {}; setRaw(t); }} onPaste={(all) => { setBatch((b) => b + 1); if (all) { setExample(false); keep.current = {}; } }} onTyping={typedOn} issues={issues} boxRef={box} caret={caret} setCaret={moveCaret} onTopLine={followBox} autoFix={autoFix} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" ref={exampleBtn} className={btn('card')} onClick={() => (own.length ? setAskExample(true) : loadExample())}>Try an example</button>
            <button type="button" className={btn('card')} onClick={(e) => steady(e.currentTarget, clearAll)} disabled={raw.trim() === headOf(raw).trim()}
              title="Removes the questions. The chapter lines stay.">Clear</button>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl bg-card p-4">
            <p className="text-[14px] text-warm-prose"><b className="text-foreground">Starting from notes?</b> Paste this prompt and your notes into ChatGPT, Gemini or Claude, then paste its reply into Questions.</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" className={btn('quiet', 'w-fit')} onClick={() => (promptChapter ? void copyPrompt(promptChapter) : setPicking(true))}>
                <ActionIcon done={done === 'prompt'}><Copy /></ActionIcon>Copy chatbot prompt
              </button>
              {promptChapter && <span className="text-[13px] text-warm-secondary">For chapter {promptChapter.chapter_no}: {promptChapter.name}. <button type="button" className={LINKISH} onClick={() => setPicking(true)}>Another chapter</button></span>}
              <span className="sr-only" aria-live="polite">{done === 'prompt' ? 'Prompt copied.' : ''}</span>
            </div>
          </div>
          <ChapterPicker open={picking} setOpen={setPicking} catalog={catalog} start={examples ? undefined : details}
            onCopy={(ch) => { void copyPrompt(ch); setPicking(false); }} />
        </section>

        <section className={SECTION} aria-labelledby="out-h" ref={results} tabIndex={-1}>
          <h2 id="out-h" className="text-[15px] font-bold text-foreground">2. Check</h2>
          <p className="text-[15px] text-foreground empty:hidden" role="status" aria-live="polite">
            {rows.length > 0 && <><b>{plural(rows.length, 'question')}</b> in {plural(chapters, 'chapter')} and {plural(topics, 'topic')}</>}
          </p>

          {issues.length > 0 && (
            <div className={cn('rounded-2xl px-4 py-3 text-[14px]', errors ? 'bg-destructive/10' : 'bg-brand-subtle')}>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <b className="text-foreground">{plural(toFix, 'problem')} to fix</b>
                {errors > 0 && <span className="flex items-center gap-1.5 text-[13px] text-warm-secondary"><span className="size-2 rounded-full bg-destructive" aria-hidden />{errors} red</span>}
                {toFix - errors > 0 && <span className="flex items-center gap-1.5 text-[13px] text-warm-secondary"><span className="size-2 rounded-full bg-brand" aria-hidden />{toFix - errors} amber</span>}
              </p>
              <ul className="mt-2 flex flex-col gap-2">
                {byProblem.slice(0, 50).map((g) => (
                  <li key={`${g.level}|${g.text}`} className="flex flex-col gap-1">
                    <div className="flex flex-wrap gap-1">
                      {g.lines.slice(0, LINE_CHIPS).map((line) => (
                        <button key={line} type="button" onClick={() => goTo(line)} aria-label={`Line ${line}: go to it`}
                          className={cn('rounded-full px-2 py-0.5 text-[12px] font-bold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                            g.level === 'error' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/85' : 'bg-brand text-brand-foreground hover:bg-brand/85')}>
                          Line {line}
                        </button>
                      ))}
                      {g.lines.length > LINE_CHIPS && <span className="px-1 py-0.5 text-[12px] font-semibold text-warm-secondary">and {g.lines.length - LINE_CHIPS} more</span>}
                    </div>
                    <p className="text-foreground">{g.text}</p>
                  </li>
                ))}
                {byProblem.length > 50 && <li className="text-warm-secondary">and {plural(byProblem.length - 50, 'more problem')}</li>}
              </ul>
            </div>
          )}
          {notes.length > 0 && <ul className="flex list-disc flex-col gap-0.5 pl-5 text-[14px] text-warm-prose">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}

          <div ref={tableBox} className="rounded-2xl bg-card p-3 sm:p-4 lg:max-h-[640px] lg:overflow-y-auto lg:overscroll-contain">
            {rows.length ? (
              <RowsTable key={batch} rows={rows} problem={status} doubts={(r) => [...(r.forced ? [`Sent with --force. The checker said: ${r.forced.join(' ')}`] : []), ...doubts(r, rows)]} doubtsLabel="Sent with a note for the HoD"
                games={(r) => usableIn({ id: String(r.line), question: r.question, answer: r.answer, also: r.also, fill: r.fill, wrong: r.wrong_options }).map((t) => GAME_NAMES[t])} />
            ) : <p className="py-6 text-center text-[14px] text-warm-secondary">Your questions will appear here.</p>}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className={cn(SECTION, files.length > 0 && 'hidden')}>
          <GamePreview rows={playable} />
        </div>
        <form className={cn(SECTION, 'lg:sticky lg:top-24', files.length > 0 && 'hidden')} onSubmit={(e) => { e.preventDefault(); trySend(); }}>
          <h2 className="text-[15px] font-bold text-foreground">4. Send for approval</h2>
          {examples > 0 && (
            <p className="rounded-2xl bg-brand-subtle px-4 py-3 text-[14px] text-foreground" role="status">
              {examples === rows.length ? "The example's questions can't be sent." : `${plural(examples, 'question is', 'questions are')} from the example and won't be sent.`}
            </p>
          )}
          <button type="submit" className={btn('brand', 'w-fit')} disabled={!listCheck || !mine.length || sending}>
            <ActionIcon done={done === 'send'}><Send /></ActionIcon>{sending ? 'Sending…' : ready && !broken.length && !stray.length ? `Send ${plural(ready, 'question')}` : 'Send'}
          </button>
          {catalog.error && !catalog.list && (
            <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">
              <b>Couldn't load the list of chapters,</b> so nothing can be sent yet. {catalog.error}{' '}
              <button type="button" className={LINKISH} onClick={onRetryCatalog}>Try again</button>
            </p>
          )}
          {!catalog.list && !catalog.error && <p className="text-[13px] text-warm-secondary">Loading the list of chapters…</p>}
          {catalog.list && !catalog.list.length && <p className="text-[13px] text-warm-secondary">The list of chapters is empty, so nothing can be sent yet. Ask an admin to add it.</p>}
          {listCheck && broken.length > 0 && <p className="text-[13px] text-warm-secondary">{plural(broken.length, 'question needs', 'questions need')} fixing first: Check says why.</p>}
          {sentNote}
          {leftOut > 0 && <p className="rounded-2xl bg-brand-subtle px-4 py-3 text-[14px] text-foreground">{plural(leftOut, 'question with a problem was', 'questions with problems were')} left out of the files you sent. Fix {leftOut === 1 ? 'it' : 'them'} in the files and drop the files here again.</p>}
          {sent && raw.trim() && (
            <button type="button" className={btn('card', 'w-fit')} onClick={() => { clearAll(); setSent(null); box.current?.focus({ preventScroll: true }); }}>Start a new batch</button>
          )}
          {sendError && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">Couldn't send: {sendError}</p>}
        </form>
        <Dialog open={!!askChange} onOpenChange={(o) => { if (!o) setAskChange(null); }}>
          <DialogContent className="max-w-md rounded-2xl bg-card">
            <DialogTitle>Clear your questions for the new {shownChange ? LABEL[shownChange.k].toLowerCase() : 'chapter'}?</DialogTitle>
            <DialogDescription>
              The Questions box has {plural(changeSays?.n ?? 0, 'question')} for {changeSays?.chapter ? `Chapter ${changeSays.chapter}` : 'the details chosen now'}. Clear {changeSays?.n === 1 ? 'it' : 'them'} to start on the new one, or keep {changeSays?.n === 1 ? 'it' : 'them'} under the new details. Clearing can be undone for a few seconds.
            </DialogDescription>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={() => askChange && applyPick(askChange.k, askChange.v, true)}>Clear and change</button>
              <button type="button" className={btn('card', 'w-full sm:w-auto')} onClick={() => askChange && applyPick(askChange.k, askChange.v, false)}>Keep them</button>
              <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => setAskChange(null)}>Cancel</button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={askExample} onOpenChange={setAskExample}>
          <DialogContent className="max-w-md rounded-2xl bg-card">
            <DialogTitle>Replace your questions with the example?</DialogTitle>
            <DialogDescription>
              The {plural(exampleSays ?? 0, 'question')} in the Questions box will be replaced by the example. You can undo it for a few seconds afterwards.
            </DialogDescription>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={loadExample}>Replace with the example</button>
              <button type="button" className={btn('card', 'w-full sm:w-auto')} onClick={() => setAskExample(false)}>Keep my questions</button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={stopped} onOpenChange={setStopped}>
          <DialogContent className="max-w-lg rounded-2xl bg-card">
            <DialogTitle>There are errors in the questions</DialogTitle>
            <DialogDescription>
              {stoppedSays?.broken ? `${stoppedSays.broken} of ${plural(stoppedSays.mine, 'question')} can't be sent as ${stoppedSays.broken === 1 ? 'it is' : 'they are'}` : 'Some lines can\'t be read'}
              {!!stoppedSays?.broken && !!stoppedSays.stray && `, and ${plural(stoppedSays.stray, 'other line')} can't be read`}. Check says what is wrong with each.
            </DialogDescription>
            <div className="flex flex-col gap-2">
              <button type="button" className={btn('brand', 'w-full')} disabled={!ready || sending} onClick={removeAndSend}>
                <Trash2 aria-hidden />{stoppedSays?.ready ? `Remove those and send ${plural(stoppedSays.ready, 'question')}` : 'Nothing left to send'}
              </button>
              <button type="button" className={btn('dark', 'w-full')} onClick={() => void copy('fix', fixPrompt(raw, rows, all))}>
                <ActionIcon done={done === 'fix'}><Copy /></ActionIcon>Copy prompt to fix them
              </button>
              <p className="min-h-[1.5em] text-[13px] text-warm-secondary" aria-live="polite">
                {done === 'fix' ? 'Copied. Paste it into the chatbot, then paste its whole reply into Questions, over the old text.' : ''}
              </p>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="mt-4"><Guide /></div>

      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center lg:hidden" aria-live="polite">
        {rows.length > 0 && !resultsInView && !files.length ? (
          <button type="button" onClick={() => scrollToEl(results.current)}
            className={cn('pointer-events-auto flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold shadow-pill', toFix ? 'bg-destructive text-destructive-foreground' : 'bg-panel text-background')}>
            {toFix ? `${plural(toFix, 'problem')} to fix · ` : ''}{plural(rows.length, 'question')} <ArrowDown className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Questions an HoD sent back to this person, with why. Opening the list marks them seen. */
function SentBackPanel({ panelRef, alerts, open, setOpen, focus, onSeen, onDismiss, onRetry, onFix }: {
  panelRef: RefObject<HTMLElement>;
  alerts: Alerts; open: boolean; setOpen: (o: boolean) => void; focus: string[];
  onSeen: (ids: string[]) => void; onDismiss: (ids: string[], gone?: boolean) => void; onRetry: () => void; onFix: (as: SentBack[]) => void;
}) {
  const list = alerts.list ?? [];
  const unseen = list.filter((a) => !a.seen);
  const unseenIds = unseen.map((a) => a.id).join(',');
  // the ones that were new when the list was opened keep their "New" label while it stays open
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!open || !unseenIds) return;
    const ids = unseenIds.split(',');
    setFresh((f) => new Set([...f, ...ids]));
    onSeen(ids);
  }, [open, unseenIds, onSeen]);
  useEffect(() => { if (!open) setFresh(new Set()); }, [open]);
  const pointAt = new Set(focus);
  /** The batches whose questions are shown ("Show the N questions"). */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  if (alerts.error && !alerts.list) {
    return (
      <section ref={panelRef} tabIndex={-1} className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground outline-none" role="alert">
        <b>Couldn't check for questions sent back to you.</b> {alerts.error}{' '}
        <button type="button" className={LINKISH} onClick={onRetry}>Try again</button>
      </section>
    );
  }
  if (!list.length) return null;
  const waitingFix = list.filter((a) => !a.now).length;

  return (
    <section ref={panelRef} tabIndex={-1} aria-labelledby="back-h" className="rounded-[24px] bg-brand-subtle p-4 outline-none sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="back-h" className="flex flex-wrap items-center gap-2 text-[15px] font-bold text-foreground">
          {plural(list.length, 'question was', 'questions were')} sent back to you
          {unseen.length > 0 && <span className="rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-brand-foreground">{unseen.length === list.length ? 'New' : `${unseen.length} new`}</span>}
        </h2>
        <button type="button" className={btn('card')} aria-expanded={open} aria-controls="back-list" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'See why'}</button>
      </div>
      {/* the summary shrinks away as the list grows, so nothing below jumps */}
      <Reveal open={!open}>
        <p className="mt-1 text-[14px] text-warm-prose">
          {!waitingFix ? (list.length === 1 ? 'It has been sent again.' : 'All of them have been sent again.')
            : waitingFix === list.length ? (list.length === 1 ? 'It needs fixing.' : list.length === 2 ? 'Both need fixing.' : `All ${list.length} need fixing.`)
            : `${waitingFix} of ${list.length} ${waitingFix === 1 ? 'needs' : 'need'} fixing.`}
        </p>
      </Reveal>
      <Reveal open={open}>
        <ul id="back-list" className="mt-3 flex flex-col gap-2">
          {sentTogether(list).map((g) => {
            const a = g[0];
            const ids = g.map((x) => x.id);
            const toFix = g.filter((x) => !x.now);
            const remove = () => { onSeen(ids); onDismiss(ids); offerUndo(g.length === 1 ? 'Removed from the list' : `${g.length} questions removed from the list`, () => onDismiss(ids, false)); };
            const chapters = uniq(g.map((x) => [x.chapter_no !== null && `Chapter ${x.chapter_no}`, x.chapter].filter(Boolean).join(': ')));
            return (
              <li key={ids.join(',')} className={cn('relative flex flex-col gap-1 rounded-2xl bg-card p-4 pr-12 text-[14px]', g.some((x) => pointAt.has(x.id)) && 'ring-2 ring-brand')}>
                <button type="button" aria-label="Remove from this list" title="Remove from this list"
                  className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full text-warm-secondary transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={remove}>
                  <X className="size-4" aria-hidden />
                </button>
                <p className="text-[12px] text-warm-meta">
                  {chapters.join(' · ')}{g.length === 1 && a.topic && ` · ${a.topic}`}
                  {g.some((x) => fresh.has(x.id)) && <span className="ml-2 rounded-full bg-brand px-1.5 py-0.5 text-[11px] font-bold text-brand-foreground">New</span>}
                </p>
                {g.length === 1 ? (
                  <>
                    <p className="text-foreground">{a.question}</p>
                    <p className="font-semibold text-foreground">{a.answer}</p>
                  </>
                ) : (
                  <p className="font-semibold text-foreground">{g.length} questions from one batch, sent back together</p>
                )}
                <p className="rounded-xl bg-brand-subtle px-3 py-2 text-foreground"><b>Why:</b> {a.note}</p>
                {g.length > 1 && (
                  <div className="text-[13px]">
                    <button type="button" className={cn(LINKISH, 'flex items-center gap-1')} aria-expanded={expanded.has(ids[0])}
                      onClick={() => setExpanded((e) => { const n = new Set(e); if (n.has(ids[0])) n.delete(ids[0]); else n.add(ids[0]); return n; })}>
                      <ChevronDown aria-hidden className={cn('size-3.5 transition-transform duration-200', expanded.has(ids[0]) && 'rotate-180')} />
                      {expanded.has(ids[0]) ? 'Hide' : 'Show'} the {g.length} questions
                    </button>
                    <Reveal open={expanded.has(ids[0])}>
                      <ol className="mt-1 flex list-decimal flex-col gap-0.5 pl-5 text-warm-prose">
                        {g.map((x) => <li key={x.id}>{x.question} <b className="text-foreground">{x.answer}</b>{x.now && <span className="text-warm-meta"> (sent again)</span>}</li>)}
                      </ol>
                    </Reveal>
                  </div>
                )}
                <p className="text-[12px] text-warm-meta">
                  Sent back by {a.reviewer}{a.reviewedAt && `, ${day(a.reviewedAt)}`}.
                  {g.length === 1 ? (a.now && (a.now === 'approved' ? ' Since sent again, and approved.' : ' Since sent again, and waiting for an HoD.'))
                    : toFix.length < g.length && ` ${g.length - toFix.length} of them since sent again.`}
                </p>
                {toFix.length > 0 && (
                  <button type="button" className={chip('dark', 'mt-1 w-fit')} onClick={() => onFix(toFix)}>
                    {toFix.length === 1 ? 'Fix it in the Questions box' : `Fix ${toFix.length === g.length ? 'them' : `the ${toFix.length} still to fix`} in the Questions box`}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Reveal>
    </section>
  );
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** The chosen value if it is one of the options; the only option when there is just one. */
const fit = <T,>(v: T, options: T[]) => (options.includes(v) ? v : options.length === 1 ? options[0] : undefined);

/** "Copy chatbot prompt" when the boxes don't name a chapter of the person's own: which chapter, from the list. */
function ChapterPicker({ open, setOpen, catalog, start, onCopy }: {
  open: boolean; setOpen: (o: boolean) => void; catalog: Catalog;
  /** The detail boxes, to start from (none while the example is loaded). */
  start?: Record<DetailKey, string>;
  onCopy: (ch: ListChapter) => void;
}) {
  const list = catalog.list ?? [];
  const [pick, setPick] = useState({ board: '', cls: '', subject: '', chapter: '' });
  useEffect(() => {
    if (!open) return;
    setPick({
      board: start ? checkBoard(start.board).name : '',
      cls: String((start && checkClass(start.class).value) ?? ''),
      subject: start ? checkSubject(start.subject).name : '',
      chapter: String((start && parseNumbered(start.chapter, 'chapter').no) ?? ''),
    });
    // starts from the boxes as they are when it opens, not as they change behind it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const boards = uniq(list.map((c) => c.board)).sort();
  const board = fit(pick.board, boards);
  const classes = uniq(list.filter((c) => c.board === board).map((c) => c.class)).sort((a, b) => b - a); // highest first
  const cls = fit(Number(pick.cls), classes);
  const subjects = uniq(list.filter((c) => c.board === board && c.class === cls).map((c) => c.subject)).sort(bySubject);
  const subject = fit(pick.subject, subjects);
  const chapters = list.filter((c) => c.board === board && c.class === cls && c.subject === subject).sort((a, b) => a.chapter_no - b.chapter_no);
  const ch = chapters.find((c) => String(c.chapter_no) === pick.chapter) ?? (chapters.length === 1 ? chapters[0] : undefined);

  const field = (label: string, value: string, options: [string, string][], change: (v: string) => void, wide?: string) => (
    <div className={cn('flex flex-col gap-1', wide)}>
      <label htmlFor={`pick-${label.toLowerCase()}`} className="text-[12px] font-semibold text-warm-secondary">{label}</label>
      <Picker id={`pick-${label.toLowerCase()}`} look="field" label={label} value={value} placeholder="Choose" disabled={!options.length}
        options={options.map(([v, text]) => ({ value: v, label: text }))} onPick={change} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg rounded-2xl bg-card">
        <DialogTitle>Which chapter are the questions for?</DialogTitle>
        <DialogDescription className="sr-only">Choose the board, class, subject and chapter.</DialogDescription>
        {!catalog.list ? (
          <p className="text-[14px] text-warm-secondary">{catalog.error ? `Couldn't load the list of chapters. ${catalog.error}` : 'Loading the list of chapters…'}</p>
        ) : !list.length ? (
          <p className="text-[14px] text-warm-secondary">The list of chapters is empty, so there is no chapter to make a prompt for yet.</p>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ch) onCopy(ch); }}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {field('Board', board ?? '', boards.map((b) => [b, b]), (v) => setPick({ board: v, cls: '', subject: '', chapter: '' }))}
              {field('Class', cls ? String(cls) : '', classes.map((c) => [String(c), String(c)]), (v) => setPick((p) => ({ ...p, cls: v, subject: '', chapter: '' })))}
              {field('Subject', subject ?? '', subjects.map((s) => [s, s]), (v) => setPick((p) => ({ ...p, subject: v, chapter: '' })), 'col-span-2 sm:col-span-1')}
              {field('Chapter', ch ? String(ch.chapter_no) : '', chapters.map((c) => [String(c.chapter_no), `${c.chapter_no}: ${c.name}`]), (v) => setPick((p) => ({ ...p, chapter: v })), 'col-span-full')}
            </div>
            {ch && ch.topics.length > 0 && <p className="text-[13px] text-warm-secondary">Topics: {ch.topics.map((t) => `${t.topic_no} ${t.name}`).join(', ')}.</p>}
            <button type="submit" className={btn('brand', 'w-fit')} disabled={!ch}><Copy aria-hidden />Copy chatbot prompt</button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The Questions box. A textarea can't style parts of its text, so a copy of the text sits behind it with the same font,
 * padding and width: the copy is invisible except for the underlines on lines with a problem. The two scroll together.
 * Moving the cursor onto an underlined line shows why it is underlined.
 */
/**
 * What a fix changed, as lines to leave alone if it is taken back: each line it rewrote (as it was), each chapter line it
 * put back (as it is now), and each Q: line it put a blank line before.
 */
function fixedLines(old: string, next: string): string[] {
  const was = old.split('\n');
  const now = next.split('\n');
  const wasSet = new Set(was);
  const nowSet = new Set(now);
  const out = was.filter((l) => !nowSet.has(l));
  const keys = new Set(was.map((l) => readMeta(l)?.key));
  for (const l of now) { const k = readMeta(l)?.key; if (k && (DETAIL_KEYS as string[]).includes(k) && !keys.has(k)) out.push(l); }
  const blankBefore = (ls: string[]) => new Set(ls.filter((l, i) => /^\s*Q:/.test(l) && i > 0 && !ls[i - 1].trim()));
  const before = blankBefore(was);
  for (const l of blankBefore(now)) if (!before.has(l) && wasSet.has(l)) out.push(l);
  return out;
}

function Editor({ value, hidden, readOnly, onChange, onPaste, onTyping, issues, boxRef, caret, setCaret, onTopLine, autoFix }: {
  value: string;
  /** The box is out of sight (question files are showing instead): its coloured copy isn't drawn, which for thousands of lines takes seconds. */
  hidden?: boolean;
  /** A pick or topic button is typing its line in. */
  readOnly?: boolean;
  onChange: (v: string) => void;
  /** A paste; `all` when it replaces all the text (or the box was empty). */
  onPaste: (all: boolean) => void;
  /** The line just typed on (null when the box is left): problems there wait until the cursor moves on. */
  onTyping: (line: number | null) => void;
  issues: Issue[];
  boxRef: RefObject<HTMLTextAreaElement>;
  /** The line the cursor is on (set from outside too, when a listed problem is clicked). */
  caret: number;
  setCaret: (line: number) => void;
  /** The box was scrolled: the line now at its top. */
  onTopLine?: (line: number) => void;
  /** The autocorrect: the text with its sure fixes, and where the caret goes (`at` null when the box isn't being typed in). */
  autoFix?: (text: string, at: number | null, leave?: ReadonlySet<string>) => { text: string; caret: number | null };
}) {
  const back = useRef<HTMLDivElement>(null);
  const pasted = useRef(false); // a paste is finished text: check all of it at once

  /*
   * The autocorrect runs a second after typing stops, and when the box is left. While the box is being typed in, the
   * change goes in as an edit of the box (so Ctrl+Z undoes it, and what was typed before it), only the part that
   * changed, and the caret's line stays where it was on screen.
   */
  const fixing = useRef(false);
  const fixTimer = useRef(0);
  const composing = useRef(false);
  /** The last fix made (the text before and after it, and the lines it changed), and lines whose fix was taken back. */
  const lastFix = useRef<{ before: string; lines: string[]; caret: number | null } | null>(null);
  const leave = useRef(new Set<string>());
  const declined = useRef<string | null>(null);
  const runFix = (focused: boolean) => {
    const ta = boxRef.current;
    if (!ta || !autoFix || ta.readOnly) return;
    // the box is back to the text from before the last fix (Ctrl+Z): those lines are left as the writer wants them
    if (lastFix.current && ta.value === lastFix.current.before) {
      for (const l of lastFix.current.lines) leave.current.add(l);
      declined.current = ta.value; // and a fix that changed no line (a blank line put in) isn't made again on this text
    }
    lastFix.current = null;
    if (ta.value === declined.current) return;
    if (focused && ta.selectionStart !== ta.selectionEnd) return; // something is selected: leave it until later
    if (focused && composing.current) return; // a phone or Indic keyboard is still composing a word: never cut in
    const old = ta.value;
    const at = focused ? ta.selectionStart : null;
    const fixed = autoFix(old, at, leave.current);
    if (fixed.text === old) return;
    const next = fixed.text;
    const lines = fixedLines(old, next);
    lastFix.current = { before: old, lines, caret: at };
    let a = 0;
    while (a < old.length && a < next.length && old[a] === next[a]) a++;
    let b = 0;
    while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
    if (!focused) {
      // the box was left: lines added above where the caret was move it down, so a Topic button pressed now (which
      // takes the focus away first) still puts its line where the caret is
      const c0 = ta.selectionStart;
      const c1 = c0 <= a ? c0 : c0 >= old.length - b ? c0 + next.length - old.length : a;
      onChange(next);
      setCaret(next.slice(0, c1).split('\n').length);
      // a change made from outside the box isn't in the browser's undo history, so it gets its own Undo; taking it back
      // also means it isn't made again
      offerUndo('Tidied the questions', () => {
        for (const l of lines) leave.current.add(l);
        if (boxRef.current?.value === next) onChange(old);
      });
      return;
    }
    const top = ta.scrollTop;
    const linesBefore = (t: string, i: number) => t.slice(0, i).split('\n').length;
    const moved = at !== null && fixed.caret !== null ? linesBefore(next, fixed.caret) - linesBefore(old, at) : 0;
    fixing.current = true;
    ta.setSelectionRange(a, old.length - b);
    const middle = next.slice(a, next.length - b);
    let ok = false;
    try { ok = document.execCommand(middle ? 'insertText' : 'delete', false, middle); } catch { ok = false; }
    fixing.current = false;
    if (!ok || ta.value !== next) onChange(next);
    const c = fixed.caret ?? next.length;
    requestAnimationFrame(() => {
      ta.setSelectionRange(c, c);
      ta.scrollTop = top + moved * (parseFloat(getComputedStyle(ta).lineHeight) || 24);
      sync();
    });
  };
  useEffect(() => {
    clearTimeout(fixTimer.current);
    // only while the box is being typed in (the boxes above it, typing boxes when the list can't load, are never fixed
    // under the writer's fingers); leaving the box runs the rest
    fixTimer.current = window.setTimeout(() => { if (document.activeElement === boxRef.current) runFix(true); }, 1000);
    return () => clearTimeout(fixTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, caret]);

  const sync = () => {
    const ta = boxRef.current;
    const b = back.current;
    if (!ta || !b) return;
    (b.firstElementChild as HTMLElement).style.width = `${ta.clientWidth}px`; // excludes the textarea's scrollbar
    b.scrollTop = ta.scrollTop;
    b.scrollLeft = ta.scrollLeft;
  };
  /** The first line still in view at the top of the box, read from the copy behind it (it wraps exactly as the box does). */
  const topLine = () => {
    const b = back.current;
    if (!b) return 1;
    const top = b.getBoundingClientRect().top + 8;
    for (const el of b.querySelectorAll<HTMLElement>('[data-l]')) {
      const r = el.getBoundingClientRect();
      if (r.height && r.bottom > top) return Number(el.dataset.l);
    }
    return 1;
  };
  useLayoutEffect(sync);
  useEffect(() => {
    const ta = boxRef.current;
    if (!ta || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(ta);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lineOf = (ta: HTMLTextAreaElement) => ta.value.slice(0, ta.selectionStart).split('\n').length;
  const onCaret = (ta: HTMLTextAreaElement) => setCaret(lineOf(ta));
  const levels = lineLevels(issues);
  const here = issues.filter((x) => x.line === caret);
  const errors = issues.filter((x) => x.level === 'error').length;

  return (
    <>
      <div className="games-editor">
        <div className="games-backdrop" ref={back} aria-hidden="true">
          <div className="games-backdrop-in">
            {(hidden ? [] : value.split('\n')).map((l, i) => {
              const level = levels.get(i + 1);
              const body = l.trim();
              const nl = i > 0 ? '\n' : '';
              if (!body) return <Fragment key={i}>{nl}<span data-l={i + 1}>{l}</span></Fragment>;
              const kind = lineKind(l);
              const lead = l.slice(0, l.indexOf(body[0]));
              const inner = <Labelled body={body} kind={kind} />;
              return (
                <Fragment key={i}>{nl}<span data-l={i + 1} className={kind ? `gl-${kind}` : undefined}>
                  {lead}{level ? <span className={`games-mark ${level}`}>{inner}</span> : inner}{l.slice(lead.length + body.length)}
                </span></Fragment>
              );
            })}
            {/* keeps an empty last line as tall as the textarea draws it */}
            {'​'}
          </div>
        </div>
        <textarea id="q" ref={boxRef} spellCheck={false} value={value} readOnly={readOnly} aria-busy={readOnly || undefined} aria-invalid={errors > 0} aria-describedby="caret-note"
          onChange={(e) => {
            onChange(e.target.value);
            // Ctrl+Z on a fix: the browser leaves the restored text selected, and the next key would replace it; the
            // caret goes back where the writer had it instead
            const undo = lastFix.current;
            if ((e.nativeEvent as InputEvent).inputType === 'historyUndo' && undo?.caret != null && e.target.value === undo.before) {
              const ta = e.target;
              const c = undo.caret;
              requestAnimationFrame(() => ta.setSelectionRange(c, c));
            }
            if (fixing.current) return; // the autocorrect's own edit, not typing
            if (pasted.current) { pasted.current = false; onCaret(e.target); onTyping(null); } else onTyping(lineOf(e.target));
          }}
          onPaste={(e) => { pasted.current = true; const t = e.currentTarget; onPaste(t.selectionStart === 0 && t.selectionEnd === t.value.length); }}
          onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
          onFocus={(e) => onCaret(e.currentTarget)} onBlur={() => { onTyping(null); clearTimeout(fixTimer.current); composing.current = false; runFix(false); }}
          onScroll={() => { sync(); onTopLine?.(topLine()); }} onSelect={(e) => onCaret(e.currentTarget)} onClick={(e) => onCaret(e.currentTarget)} onKeyUp={(e) => onCaret(e.currentTarget)}
          placeholder={'One block per question, like this:\n\nTopic 1: Chemical Equations\n\nQ: The question\nA: The answer\nFill: A sentence with ___ where the answer goes\nWrong: Wrong option; another; another\nLevel: easy'} />
      </div>
      <p id="caret-note" aria-live="polite"
        className={cn('min-h-[1.5em] text-[14px]', here.length ? (here.some((x) => x.level === 'error') ? 'text-destructive' : 'text-brand-deep') : 'text-warm-secondary')}>
        {here.length
          ? <span key={`l${caret}`}><b>Line {caret}:</b> {here.map((x) => x.text).join(' ')}</span>
          : issues.length
            ? <span key="hint"><span className="games-mark error">Red</span> and <span className="games-mark warn">amber</span> lines need fixing before their questions can be sent. Put the cursor on one to see why.</span>
            : ' '}
      </p>
    </>
  );
}
