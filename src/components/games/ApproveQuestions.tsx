import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, Copy, Download, Gamepad2, Inbox, Loader2, MoreHorizontal, Pencil, Search, SkipForward, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { nextTabKey } from '@/components/admin/AdminTabs';
import { APPROVED_PAGE, type GamesApi } from '@/lib/games/api';
import { matchesSearch, searchParts, setStatus, toCSV, toJSON, type QuestionEdit, type Bank, type BankQuestion, type Batch, type ListChapter, type ReviewerDetails, type Status, type Target } from '@/lib/games/rows';
import { boardsOf, gradesOf, readDetails, saveDetails, subjectsOf } from '@/lib/games/reviewer-details';
import { SKIP_DAYS, skipBatchHere, skippedBatches } from '@/lib/games/skipped';
import { DetailsPanel } from './GetQuestions';
import { EditQuestion } from './EditQuestion';
import { openGames, QuestionGames, warmGames } from './QuestionGames';
import { APPROVE_TOUR, Tour } from './Tour';
import { cn } from '@/lib/utils';
import { btn, chip, copyText, download, FIELD, lessMotion, LINKISH, plural, useEnter, useLatch, when } from './helpers';
import { keepUndo, offerUndo } from './Undo';
import { markCopied, readCopied } from '@/lib/games/copied';
import { Empty, FadeAway, Loading, LoadFailed, Morph, Reveal, RowsTable, SlidingPill } from './shared';
import { MyProgress } from './TargetBar';
import { showToast } from './Toast';
import { asText, doubts } from '@/lib/games/format';
import { rejectedPrompt } from '@/lib/games/prompt';
import { ACTIVITY_EVENTS, holdLost, unsavedMessage, unsavedWords, type EditDraft, type Unsaved } from '@/lib/games/unsaved';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from './Popup';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

/* Approve questions. A reviewer sees only their own: press Get questions and the batches they are given (one chapter each) are
   theirs to check, shown under Waiting; what they approved and what they rejected themselves are under Approved and Rejected.
   Nobody sees the whole waiting pile, who wrote a batch, how many questions are waiting, or what anyone else decided (the
   database only gives a person their own: `my_waiting`, `my_decided`). Approved questions go into the question bank the games
   use. Every change is saved at once and can be undone for a few seconds, and the database checks every call. */

const TABS: { key: Status; label: string; hint: string }[] = [
  { key: 'pending', label: 'Waiting', hint: '' },
  { key: 'approved', label: 'Approved', hint: 'The questions you approved, by chapter.' },
  { key: 'rejected', label: 'Rejected', hint: 'The questions you rejected, with the reason you gave.' },
];

/**
 * Questions whose "Please check" notes the reviewer cleared (the cross): hidden until the page is opened again. Kept in this
 * page's memory only, never saved, so the notes come back on the next visit.
 */
const cleared = new Set<string>();

/** The flagged questions' box for one batch: looking at them, writing why they are rejected, or what was done. */
interface Review {
  batch: string;
  /** Asking first (Approve all on a flagged batch), the flagged questions, why they are rejected, or what was done. */
  phase: 'ask' | 'list' | 'why' | 'done';
  /** When it asked: how many were flagged, of how many waiting (kept, so the words don't change as it closes). */
  n: number; total: number;
  sent: string[]; cleared: string[]; undoSend?: () => void;
}

type Decided = 'approved' | 'rejected';
/** Which chapter a question is in (older questions without a chapter code: by its board, class, subject and chapter). */
const chapterKey = (q: BankQuestion) => q.chapter_id ?? [q.board, q.class, q.subject, q.chapter_no, q.chapter].join('|');
const NO_PAGES = { started: false, loading: false, done: false, last: undefined as BankQuestion | undefined };

/** Adds questions (and their batches) the page doesn't have yet. */
const merge = (b: Bank, more: Bank): Bank => {
  const have = new Set(b.questions.map((q) => q.id));
  const batches = new Set(b.batches.map((x) => x.id));
  return { batches: [...b.batches, ...more.batches.filter((x) => !batches.has(x.id))], questions: [...b.questions, ...more.questions.filter((q) => !have.has(q.id))] };
};
/** The page's copy with its waiting questions replaced by what the database says the person holds now (the decided ones stay). */
/** How long the search box takes to slide back into its button (`games-search-shut` in games.css). */
const SEARCH_SHUT_MS = 180;
const withWaiting = (b: Bank | null, mine: Bank): Bank => merge({ batches: b?.batches ?? [], questions: (b?.questions ?? []).filter((q) => q.status !== 'pending') }, mine);
/** Puts these questions back as they were (and back on the page, if a reload took them off it: moved to waiting, then undone). */
const restore = (b: Bank, qs: BankQuestion[]): Bank => {
  const have = new Set(b.questions.map((q) => q.id));
  return { ...b, questions: [...b.questions.map((q) => qs.find((o) => o.id === q.id) ?? q), ...qs.filter((q) => !have.has(q.id))] };
};

/** Renewing a hold: every 45 seconds while the page is open; 5 minutes with nothing touched gives the batches back. Closed, the
 * database lets a hold go 2 minutes after the last renewal. */
const BEAT_MS = 45_000;
const IDLE_MS = 5 * 60_000;
const TOUR_SEEN = 'games.approveTourSeen';
const SKIPPED_QS = 'games.skippedQuestions';
const SIZES_KEY = 'games.batchSizes';
/** Small text buttons for the lesser actions (Copy batch, Skip batch, Skip on a question): no fill until pointed at. */
/** The team's target as last read, with this person's own count, and what they have checked (`localStorage`), so the line
 * shows at once on the next visit while the new numbers load. */
const TARGET_KEY = 'games.myTarget';
const CHECKED_KEY = 'games.myBatchesWeek';
const cached = <T,>(key: string): T | undefined => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? undefined; } catch { return undefined; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v ?? null)); } catch { /* full or blocked: it just loads */ } };

const GHOST = 'tap-44 inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-warm-secondary transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus [&_svg]:size-3.5 [&_svg]:shrink-0';
const DETAILS_ASKED = 'games.detailsAsked';
const flag = (key: string) => { try { return !!localStorage.getItem(key); } catch { return false; } };
const setFlag = (key: string) => { try { localStorage.setItem(key, '1'); } catch { /* private window: asked again next visit */ } };

/** `canDownload`: admins can download a chapter's approved questions. */
export function ApproveQuestions({ api, canDownload, canSeeAll = false, catalog, active = true }: { api: GamesApi; canDownload: boolean;
  /** An admin: the Rejected tab copies every rejected question, with its reason, as a prompt for the AI to fix. */
  canSeeAll?: boolean;
  /** The fixed list of chapters, for the boards, grades and subjects in "Your details" (without it, what the questions here have). */
  catalog?: ListChapter[];
  /** On screen (it stays mounted under the other parts): the target is read again each time it comes back. */
  active?: boolean }) {
  /** The page's copy: the person's waiting questions, and the approved and rejected pages loaded so far. */
  const [bank, setBank] = useState<Bank | null>(null);
  const [error, setError] = useState('');
  // approved and rejected questions, a page at a time: `last` is the oldest one loaded, `done` when there are no older ones
  const [pages, setPages] = useState<Record<Decided, typeof NO_PAGES>>({ approved: NO_PAGES, rejected: NO_PAGES });
  const [saveError, setSaveError] = useState('');
  const [tab, setTab] = useState<Status>('pending');
  const [back, setBack] = useState<{ where: string; ids: string[] } | null>(null); // the "why?" box that is open
  const [reason, setReason] = useState('');
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const leavingNow = useRef(new Set<string>());
  const [downloading, setDownloading] = useState(false);
  const [, setNotesTick] = useState(0);
  /** "Approve all" on a batch with flagged questions asks first, and the same box goes on to show them: one box whose
   * steps change in place (`Morph`), so nothing closes and opens again in between. */
  const [review, setReview] = useState<Review | null>(null);
  const shownReview = useLatch(review);
  const panel = useRef<HTMLDivElement>(null);
  useEnter(panel, tab);
  const [reviewWhy, setReviewWhy] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  /** Get questions: the person's saved details, and the box and message around the button. */
  const [details, setDetails] = useState<ReviewerDetails | null>(readDetails);
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** The Details popup opened by itself (the first visit): it grows in where it is, as no button opened it. */
  const [detailsAuto, setDetailsAuto] = useState(false);
  const [getting, setGetting] = useState(false);
  const [gotNote, setGotNote] = useState('');
  const [copyingAll, setCopyingAll] = useState(false);
  /** The database has no games.all_rejected yet: the Rejected tab is the person's own, and Copy all says so. */
  const noAllRejected = useRef(false);
  /** Admins' Rejected tab: the questions already copied for the AI, in this browser (they sit under Copied). */
  const [copiedIds, setCopiedIds] = useState<Set<string>>(() => (canSeeAll ? readCopied() : new Set()));
  const [copiedOpen, setCopiedOpen] = useState(false);
  /** Skip batch: whether the database can give one batch back, and the batch whose "skip it?" question is open. */
  const [canSkip, setCanSkip] = useState(false);
  const [skipAsk, setSkipAsk] = useState<string | null>(null);
  /** Edit: whether the database can save one (games_pending.sql part 1), and the question whose editor is open. */
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const shownEditing = useLatch(editing);
  /** The words in the open Edit box (kept here so they survive the box going away), and words kept on screen after a batch went back. */
  const draft = useRef<EditDraft | null>(null);
  const [lost, setLost] = useState<Unsaved | null>(null);
  const [lostCopied, setLostCopied] = useState(false);
  useEffect(() => {
    let current = true;
    api.hasSkip().then((ok) => { if (current) setCanSkip(ok); }, () => {});
    api.hasEdit().then((ok) => { if (current) setCanEdit(ok); }, () => {});
    return () => { current = false; };
  }, [api]);
  /** Skip question: questions the person passed over, hidden from their batch (kept for this browser tab). When only skipped questions
   * are left in a batch, the batch goes back (`release_batch`) and is not given to them again (the device's skip list). */
  const [skippedQs, setSkippedQs] = useState<Set<string>>(() => { try { return new Set(JSON.parse(sessionStorage.getItem(SKIPPED_QS) ?? '[]') as string[]); } catch { return new Set(); } });
  const skipQuestion = (id: string) => setSkippedQs((s) => {
    const next = new Set(s).add(id);
    try { sessionStorage.setItem(SKIPPED_QS, JSON.stringify([...next])); } catch { /* storage blocked: this visit only */ }
    return next;
  });
  const releasing = useRef(new Set<string>());
  /** The person has decided something this visit: the empty page then says they are done, not that nothing is there. */
  const [didSome, setDidSome] = useState(false);
  /** The team's target with the person's own count (a quiet line at the top of Waiting); read again a moment after each change. */
  // the last count read is kept in this browser, so the line shows at once on the next visit while the new one loads
  const [target, setTarget] = useState<Target | null | undefined>(() => cached<Target>(TARGET_KEY));
  /** What this person has checked (always shown, target or not); kept in the browser the same way. */
  const [checked, setChecked] = useState<number | undefined>(() => { const n = cached<number>(CHECKED_KEY); return typeof n === 'number' ? n : undefined; });
  /** Each batch's size when it was first shown, so its line can say how many of its questions are done (approved or
   * rejected: a skipped question still counts as waiting). Kept for the tab, so a reload doesn't start the line again. */
  const sizes = useRef<Record<string, number>>((() => { try { return JSON.parse(sessionStorage.getItem(SIZES_KEY) ?? '{}') as Record<string, number>; } catch { return {}; } })());
  const sizeOf = (id: string, now: number) => {
    const n = Math.max(sizes.current[id] ?? 0, now);
    if (n !== sizes.current[id]) {
      sizes.current[id] = n;
      try { sessionStorage.setItem(SIZES_KEY, JSON.stringify(sizes.current)); } catch { /* storage blocked: this visit only */ }
    }
    return n;
  };
  /** Get questions was pressed before there were details: it goes on once they are saved. */
  const wantGet = useRef(false);
  /** Their board has nothing more (up to their class) and they said yes to another board: it is tried after their own each time, until they close the page. */
  const [asBoard, setAsBoard] = useState<string | null>(null);
  /** Nothing left on this board for their class and below: one popup, offering the other board that has some (`next`), or saying so. */
  const [finished, setFinished] = useState<{ board: string; next: string | null; d: ReviewerDetails } | null>(null);
  const shownFinished = useLatch(finished);
  /** Get questions gave nothing because today's most batches are done: that number, said in a popup. */
  const [dayDone, setDayDone] = useState<number | null>(null);
  const shownDayDone = useLatch(dayDone);
  /** The batches went back because the page was left alone or closed: said until the person fetches again. */
  const [timedOut, setTimedOut] = useState(false);
  /** The first-time tour of the buttons, shown once the first batches are in. */
  const [tour, setTour] = useState(false);
  const tourWanted = useRef(false);
  const closeTour = useCallback(() => { setTour(false); setFlag(TOUR_SEEN); }, []);
  /** What the page holds right now, for the timer that renews the person's batches (which must not be restarted by every change). */
  const allWaiting = (bank?.questions ?? []).filter((q) => q.status === 'pending');
  /** What the person still has to decide: their waiting questions less the ones they skipped. */
  const toDecide = allWaiting.filter((q) => !skippedQs.has(q.id));
  const waitingBatches = [...new Set(toDecide.map((q) => q.batch))];
  // a batch with nothing left but skipped questions goes back at once, and is not given to this person again
  const onlySkipped = [...new Set(allWaiting.filter((q) => skippedQs.has(q.id)).map((q) => q.batch))]
    .filter((b) => !waitingBatches.includes(b) && !releasing.current.has(b));
  useEffect(() => {
    for (const b of onlySkipped) {
      releasing.current.add(b);
      api.skipBatch(b).then(() => {
        skipBatchHere(b);
        setBank((x) => x && { ...x, questions: x.questions.filter((q) => !(q.batch === b && q.status === 'pending')) });
      }, (e: Error) => { releasing.current.delete(b); setSaveError(`Couldn't give back the skipped questions: ${e.message}`); });
    }
  }, [onlySkipped.join(), api]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef<string[]>([]);
  latest.current = waitingBatches;

  /** Return all, while its Undo is offered: the batches are off the page but still held, and given back once the Undo goes. */
  const returning = useRef<{ undo: number; batches: Set<string> } | null>(null);
  // leaving the page while the Undo is up gives them back then
  useEffect(() => () => { if (returning.current) keepUndo(returning.current.undo); }, []);
  /** What the person holds, less any batches being returned. */
  const held = (m: Bank): Bank => {
    const r = returning.current;
    return r ? { ...m, questions: m.questions.filter((q) => !(q.status === 'pending' && r.batches.has(q.batch))) } : m;
  };
  /** Asks the database what the person holds now (keeping what is on screen until it answers). */
  const load = useCallback(() => {
    setError('');
    api.loadMine().then((m) => setBank((b) => withWaiting(b, held(m))), (e: Error) => setError(e.message));
  }, [api]);
  useEffect(load, [load]);
  // a batch went back (left alone, a hold that lapsed, Return all) while an Edit box or a reason held words: keep them on screen
  useEffect(() => {
    if (!bank) return;
    // a question given back leaves the page; one that was decided stays on it
    const u = unsavedWords({ editing, draft: draft.current, why: back, reason }, new Set(bank.questions.map((q) => q.id)));
    if (!u) return;
    setLost(u);
    setLostCopied(false);
    setEditing(null);
    setBack(null);
    setReason('');
    draft.current = null;
  }, [bank, editing, back, reason]);
  // the target's count, a moment after anything is decided (or undone, or given back)
  const decidedNow = bank ? bank.questions.filter((q) => q.status !== 'pending').length + bank.batches.length : -1;
  // and again once a decision is saved: a slow save could land after the read above, leaving the count one batch behind
  const [savedTick, setSavedTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const t = setTimeout(() => { api.loadTarget().then((x) => { if (live) { setTarget(x); keep(TARGET_KEY, x); } }, () => { /* no line: the rest of the page still works */ });
      api.loadChecked().then((x) => { if (live) { setChecked(x); keep(CHECKED_KEY, x); } }, () => { /* the same */ }); }, decidedNow < 1 ? 0 : 900);
    return () => { live = false; clearTimeout(t); };
  }, [api, decidedNow, savedTick, active]);

  // Renew the person's hold while the page is open; 5 minutes with nothing touched gives the batches back at once, and the person is
  // told to fetch again. A closed page stops renewing, so the database lets them go 2 minutes later (a reload in between keeps them).
  const holding = waitingBatches.length > 0;
  useEffect(() => {
    if (!holding) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ACTIVITY_EVENTS;
    for (const e of events) window.addEventListener(e, touch, { passive: true, capture: true });
    const beat = () => {
      if (Date.now() - last > IDLE_MS) {
        void api.releaseClaims().catch(() => {}).finally(() => { setTimedOut(true); load(); });
        return;
      }
      api.keepClaims().then((held) => {
        if (!latest.current.some((id) => !held.includes(id))) return;
        setTimedOut(true);
        load();
      }, () => {});
    };
    const timer = window.setInterval(beat, BEAT_MS);
    const back = () => { if (!document.hidden) beat(); }; // back after a while: find out at once whether they lapsed
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, touch, { capture: true });
      document.removeEventListener('visibilitychange', back);
    };
  }, [holding, api, load]);

  // the first time after the update, with no details yet: the Details popup opens by itself, once
  useEffect(() => {
    if (!bank || details || flag(DETAILS_ASKED)) return;
    setFlag(DETAILS_ASKED);
    setDetailsAuto(true);
    setDetailsOpen(true);
  }, [bank, details]);

  // the first time batches are in: what each button does
  useEffect(() => {
    if (!tourWanted.current || getting || detailsOpen || !bank || !holding) return;
    // the flag goes down only when the tour opens: a reload of the list in the meantime restarts this wait
    const t = window.setTimeout(() => { tourWanted.current = false; setTour(true); }, 450);
    return () => window.clearTimeout(t);
  }, [getting, detailsOpen, bank, holding]);

  /** The next page of what the person approved or rejected (the first when the tab opens). An admin's Rejected tab is
   * everyone's, all at once (owner, 25 December 2026); without games.all_rejected it is their own, page by page. */
  const loadMore = (status: Decided) => {
    const page = pages[status];
    setPages((p) => ({ ...p, [status]: { ...p[status], started: true, loading: true } }));
    if (canSeeAll && status === 'rejected' && !page.last && !noAllRejected.current) {
      api.loadAllRejected().then((got) => {
        if (!got) { noAllRejected.current = true; loadMore(status); return; }
        const ids = new Set(got.questions.map((q) => q.id));
        setBank((b) => b && merge({ ...b, questions: b.questions.filter((q) => !ids.has(q.id)) }, got));
        setPages((p) => ({ ...p, rejected: { started: true, loading: false, done: true, last: got.questions.at(-1) } }));
      }, (e: Error) => {
        setPages((p) => ({ ...p, rejected: { ...p.rejected, loading: false } }));
        setSaveError(`Couldn't load the rejected questions: ${e.message}`);
      });
      return;
    }
    api.loadDecided(status, page.last).then((got) => {
      setBank((b) => b && merge(b, got));
      setPages((p) => ({ ...p, [status]: { started: true, loading: false, done: got.questions.length < APPROVED_PAGE, last: got.questions.at(-1) ?? page.last } }));
    }, (e: Error) => {
      setPages((p) => ({ ...p, [status]: { ...p[status], loading: false } }));
      setSaveError(`Couldn't load your ${status} questions: ${e.message}`);
    });
  };
  useEffect(() => { if (tab !== 'pending' && bank && !pages[tab].started) loadMore(tab); });

  /** When a save fails, say so, put its questions back as they were (any later change stays) and show what the database
   * really holds. */
  const failed = (e: unknown, old?: BankQuestion[]) => {
    setSaveError(`That change wasn't saved: ${(e as Error).message}`);
    if (old) setBank((b) => b && restore(b, old));
    load();
  };
  const refresh = () => { setBank(null); load(); };
  /** One chapter's approved questions as a file, straight from the database (so it has all of them, not only the
   * pages loaded here). */
  const downloadChapter = (chapterId: string, csv: boolean) => {
    setDownloading(true);
    api.loadQuestionBank()
      .then((all) => {
        const rows = all.filter((q) => q.chapter_id === chapterId);
        return csv ? download(`${chapterId}-approved.csv`, toCSV(rows), 'text/csv') : download(`${chapterId}-approved.json`, toJSON(rows), 'application/json');
      }, (e: Error) => setSaveError(`Couldn't download the chapter: ${e.message}`))
      .finally(() => setDownloading(false));
  };

  /** Search on the Approved and Rejected tabs: a small button opens the box; another tab starts it again, closed. */
  const [search, setSearch] = useState<{ open: boolean; text: string }>({ open: false, text: '' });
  /** The search box sliding shut (it slides back into its button, which then takes the focus). */
  const [searchShutting, setSearchShutting] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    if (searchShutting) return;
    if (lessMotion()) { setSearch({ open: false, text: '' }); requestAnimationFrame(() => searchButton.current?.focus()); return; }
    setSearchShutting(true);
    window.setTimeout(() => {
      setSearchShutting(false);
      setSearch({ open: false, text: '' });
      requestAnimationFrame(() => searchButton.current?.focus());
    }, SEARCH_SHUT_MS);
  };
  const selectTab = (t: Status) => { setTab(t); setBack(null); setSearch({ open: false, text: '' }); setSearchShutting(false); };
  /** Asks for batches: their own board first (their class and below, never above); `pick`, a board they just said yes to, instead. */
  const runClaim = (d: ReviewerDetails, pick?: string) => {
    setGetting(true);
    setGotNote('');
    setTimedOut(false);
    setSaveError('');
    const ask = (board: string, other: boolean) => api.claimBatches({ ...d, board }, 3, other, skippedBatches()).then((r) => ({ r, board }));
    const nothing = (x: { r: { claimed: string[]; holding: string[]; dayLimit?: number | null } }) => !x.r.claimed.length && !x.r.holding.length && !x.r.dayLimit;
    (pick ? ask(pick, true) : ask(d.board, false).then((x) => (nothing(x) && asBoard ? ask(asBoard, true) : x)))
      .then(({ r, board }) => {
        selectTab('pending');
        if (r.claimed.length && !flag(TOUR_SEEN)) tourWanted.current = true;
        load();
        if (r.claimed.length) return; // given: they are on the page, which says so
        if (r.holding.length) { setGotNote(`You still have ${plural(r.holding.length, 'batch', 'batches')} to check. Get questions comes back when ${r.holding.length === 1 ? 'it is' : 'they are'} all decided.`); return; }
        if (r.dayLimit) { setDayDone(r.dayLimit); return; }
        // nothing for them on this board: another board that has questions for them is offered, or it is said that there are none
        setFinished({ board, next: r.nextBoard, d });
      }, (e: Error) => {
        setSaveError(/claim_batches|does not exist|schema cache/i.test(e.message) ? "Get questions isn't set up on the database yet. Ask the moderator to run its SQL file." : e.message);
      }).finally(() => setGetting(false));
  };
  const getQuestions = () => {
    // batches just returned go back first, so new ones can be given (their Undo goes with them)
    if (returning.current) {
      const r = returning.current;
      returning.current = null;
      keepUndo(r.undo);
      setGetting(true);
      void api.releaseClaims().catch(() => {}).finally(() => { setGetting(false); getQuestions(); });
      return;
    }
    if (details) runClaim(details);
    else { wantGet.current = true; setDetailsAuto(false); setDetailsOpen(true); }
  };
  const saveMine = (d: ReviewerDetails) => {
    saveDetails(d);
    setDetails(d);
    setDetailsOpen(false);
    if (wantGet.current) { wantGet.current = false; runClaim(d); }
  };
  // WAI-ARIA tabs: arrows, Home and End move and select
  const onTabKeyDown = (ev: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextTabKey(TABS.map((t) => t.key), tab, ev.key) as Status | null;
    if (!next) return;
    ev.preventDefault();
    selectTab(next);
    document.getElementById(`games-tab-${next}`)?.focus();
  };

  if (!bank) {
    return error ? <LoadFailed what="Your questions" error={error} onRetry={refresh} /> : <Loading label="Loading your questions" />;
  }

  const places = catalog?.length ? catalog : bank.questions;

  /** Rows fade out, then move, and the change is saved; every action can be undone for a few seconds. */
  /** `toast`: offer Undo in a toast (not when the flagged box offers its own). */
  const act = (asked: string[], status: Status, note = '', toast = true) => {
    // a row on its way out takes no second press (a quick double click would decide it twice, with two Undos)
    const ids = asked.filter((id) => !leavingNow.current.has(id));
    if (!ids.length) return () => {};
    const before = bank;
    const old = before.questions.filter((q) => ids.includes(q.id));
    setBack(null);
    setReason('');
    setSaveError('');
    for (const id of ids) leavingNow.current.add(id);
    setLeaving(new Set(leavingNow.current));
    if (status !== 'pending') setDidSome(true);
    setTimeout(() => {
      setBank((b) => setStatus(b ?? before, ids, status, note, new Date().toISOString()));
      for (const id of ids) leavingNow.current.delete(id);
      setLeaving(new Set(leavingNow.current));
    }, 220);
    // after the row has left: questions that stayed rejected (the same question was sent again) come back
    const left = new Promise((done) => setTimeout(done, 240));
    Promise.all([api.saveStatus(ids, status, note), left]).then(([r]) => {
      setSavedTick((n) => n + 1);
      const kept = old.filter((q) => r.skipped.includes(q.id));
      if (kept.length) {
        setBank((b) => b && restore(b, kept));
        setSaveError(`${plural(kept.length, 'question')} stayed rejected: the same question was sent again and is already waiting or approved.`);
      }
      // moved back to waiting: they show there again only while their batch is still the person's; otherwise it is back with everyone
      if (status === 'pending') {
        api.loadMine().then((m) => {
          setBank((b) => withWaiting(b, held(m)));
          if (ids.some((id) => !m.questions.some((q) => q.id === id))) setGotNote('Moved back. Part of it is no longer in a batch you hold, so someone else will check it.');
        }, () => {});
      }
    }, (e) => {
      failed(e, old);
      // a rejection's typed reason is kept when the hold had lapsed
      if (status === 'rejected' && note.trim() && holdLost((e as Error).message)) { setLost({ kind: 'reason', text: note }); setLostCopied(false); }
    });
    const did = status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'moved to waiting';
    const undo = () => {
      // only these questions go back: another change made since (approving the next batch) stays as it is
      setBank((b) => b && restore(b, old));
      // put each question back as it was (rejected questions keep their own reason), one group after another
      const groups = new Map<string, BankQuestion[]>();
      for (const q of old) groups.set(`${q.status}\u0000${q.note}`, [...(groups.get(`${q.status}\u0000${q.note}`) ?? []), q]);
      [...groups.values()].reduce<Promise<unknown>>((done, qs) => done.then(() => api.saveStatus(qs.map((q) => q.id), qs[0].status, qs[0].note)), Promise.resolve(null))
        .then(() => undefined, (e) => failed(e));
    };
    if (toast) offerUndo(`${plural(ids.length, 'question')} ${did}`, undo);
    return undo;
  };

  /** A question's "Please check" notes, unless the reviewer cleared them; `qs` its batch, for notes that compare questions. */
  const notesOf = (q: BankQuestion, qs: BankQuestion[]) => (cleared.has(q.id) ? [] : doubts(q, qs));
  const clearNotes = (ids: string[], on = true) => { for (const id of ids) { if (on) cleared.add(id); else cleared.delete(id); } setNotesTick((n) => n + 1); };
  const waitingIn = (batch: string) => toDecide.filter((q) => q.batch === batch);
  const flaggedIn = (batch: string) => { const qs = waitingIn(batch); return qs.filter((q) => notesOf(q, qs).length); };
  /** "Approve all": straight away, unless some of the batch is flagged. */
  const approveAll = (batch: string) => {
    const flagged = flaggedIn(batch).length;
    if (flagged) { setReviewWhy(''); setReview({ batch, phase: 'ask', n: flagged, total: waitingIn(batch).length, sent: [], cleared: [] }); }
    else act(waitingIn(batch).map((q) => q.id), 'approved');
  };
  /** Gives a batch back (the person doesn't know its topic): it goes to someone else, and this device never asks for it again for two weeks. */
  const doSkip = (id: string) => {
    setSkipAsk(null);
    setSaveError('');
    api.skipBatch(id).then(() => {
      skipBatchHere(id);
      setBank((b) => b && { ...b, questions: b.questions.filter((q) => !(q.batch === id && q.status === 'pending')) });
      setGotNote(`Skipped. It goes to someone else, and you won't be given it again for ${SKIP_DAYS / 7} weeks.`);
    }, (e: Error) => setSaveError(`Couldn't skip that batch: ${e.message}`));
  };
  /** Return all: every batch they hold leaves the page at once, with an Undo; they are given back when the Undo goes (or
   * at once, when the person presses Get questions or leaves the page). */
  const returnAll = () => {
    if (returning.current) return;
    setSaveError('');
    const old = allWaiting;
    const batches = new Set(old.map((q) => q.batch));
    const give = () => {
      if (returning.current?.batches !== batches) return;
      returning.current = null;
      api.releaseClaims().then(load, (e: Error) => { setSaveError(`Couldn't return the batches: ${e.message}`); load(); });
    };
    const undo = offerUndo(`${plural(batches.size, 'batch', 'batches')} returned`, () => {
      if (returning.current?.batches !== batches) return;
      returning.current = null;
      setBank((b) => b && restore(b, old));
      setGotNote('');
    }, give);
    returning.current = { undo, batches };
    setBank((b) => b && { ...b, questions: b.questions.filter((q) => !(q.status === 'pending' && batches.has(q.batch))) });
    setGotNote('Returned. Someone else can check them now.');
  };
  /** Closing the flagged box: questions just rejected in it take the box's Undo with them, so the usual toast offers it instead. */
  const closeReview = () => {
    if (review?.undoSend && review.sent.length) offerUndo(`${plural(review.sent.length, 'question')} rejected`, review.undoSend);
    setReview(null);
  };
  /** Saves an edit (the database checks it again), shows it at once and fetches what the database now holds. */
  const saveEdit = (q: BankQuestion, e: QuestionEdit) => api.editQuestion(q.id, e).then(() => {
    setBank((b) => b && { ...b, questions: b.questions.map((x) => (x.id === q.id ? { ...x, ...e, edited: true } : x)) });
    setEditing(null);
    draft.current = null;
    clearNotes([q.id], false); // the notes are worked out again for the new words
    load();
  }, (err: Error) => {
    // the hold lapsed: nothing was saved. Keep the words on screen, and show what the person holds now
    if (!holdLost(err.message) || draft.current?.id !== q.id) throw err;
    setLost({ kind: 'edit', text: draft.current.text });
    setLostCopied(false);
    setEditing(null);
    draft.current = null;
    load();
  });
  /** Rejected tab, admins: every rejected question (the ones the search finds, while it is open), with its reason, as one
   * prompt for the AI to fix; its answer is pasted into Write questions and sent again. */
  const copyAllRejected = async () => {
    if (noAllRejected.current) { setSaveError('Copying every rejected question needs the latest games_pending.sql to be run first.'); return; }
    // what the tab already holds: everyone's rejected questions not copied before, less those sent again with the same words
    const words = search.open ? search.text.trim() : '';
    const pick = (bank?.questions ?? []).filter((q) => q.status === 'rejected' && !q.resent && !copiedIds.has(q.id) && (!words || matchesSearch(q, words)));
    if (!pick.length) { showToast(words ? `No new rejected question has "${words}"` : 'No new rejected questions to copy'); return; }
    setCopyingAll(true);
    setSaveError('');
    const ok = await copyText(rejectedPrompt(pick));
    setCopyingAll(false);
    if (!ok) { setSaveError("Couldn't copy the rejected questions. Try again."); return; }
    // they move under Copied, so the next copy takes only new ones; Undo moves them back
    const ids = pick.map((q) => q.id);
    setCopiedIds(markCopied(ids));
    offerUndo(`Copied ${plural(pick.length, 'rejected question')}`, () => setCopiedIds(markCopied(ids, false)));
  };
  const copyBatch = async (batch: string, qs: BankQuestion[]) => {
    if (!(await copyText(asText(qs)))) { setSaveError("Couldn't copy the batch. Select the questions and copy them instead."); return; }
    setCopied(batch);
    window.setTimeout(() => setCopied((c) => (c === batch ? null : c)), 1800);
  };

  const shown = tab === 'pending' ? toDecide : bank.questions.filter((q) => q.status === tab);
  /** What the search finds on the Approved or Rejected tab; null with nothing typed. */
  const found = tab !== 'pending' && search.open && search.text.trim() ? shown.filter((q) => matchesSearch(q, search.text)) : null;
  /** An admin's Rejected tab: those already copied for the AI (or sent again since) go in a section of their own below. */
  const splitCopied = canSeeAll && tab === 'rejected' && !noAllRejected.current;
  const isCopied = (q: BankQuestion) => splitCopied && (copiedIds.has(q.id) || !!q.resent);
  const fresh = (found ?? shown).filter((q) => !isCopied(q));
  const done = (found ?? shown).filter(isCopied);
  /** The words drawn with what the search found highlighted. */
  const mark = (t: string): ReactNode => (found ? <Found text={t} typed={search.text} /> : t);
  const rowClass = (q: BankQuestion) => (leaving.has(q.id) ? 'pointer-events-none opacity-0' : '');

  /** The "why is this being rejected?" box, under a row or a batch. */
  const whyBox = (where: string, ids: string[]) => (
    <Reveal open={back?.where === where}>
    <form className="mt-2 flex flex-col gap-2 rounded-2xl bg-muted p-3" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) act(ids, 'rejected', reason); }}>
      <label htmlFor={`why-${where}`} className="text-[13px] font-semibold text-foreground">Why {ids.length > 1 ? 'are these' : 'is this'} being rejected? You see this in the Rejected tab.</label>
      <textarea id={`why-${where}`} rows={2} maxLength={500} value={reason} autoFocus onChange={(e) => setReason(e.target.value)}
        className={cn(FIELD, 'resize-y py-2')} placeholder="e.g. The answer should be Rusting, not Rust." />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={chip('reject')} disabled={!reason.trim()}>Reject</button>
        <button type="button" className={chip('card')} onClick={() => setBack(null)}>Cancel</button>
      </div>
    </form>
    </Reveal>
  );

  /** The other questions of its batch a puzzle may join it with (not the ones skipped). */
  const othersOf = (q: BankQuestion) => (bank?.questions ?? []).filter((x) => x.batch === q.batch && x.id !== q.id && !skippedQs.has(x.id));
  const gamesButton = (q: BankQuestion) => (
    <button type="button" aria-label="See it in the games" title="Games: play it in each game" onPointerEnter={() => warmGames(q, othersOf(q))} onFocus={() => warmGames(q, othersOf(q))} onClick={() => openGames(q, othersOf(q))} className={cn(GHOST, 'text-[12px] hover:bg-muted lg:size-8 lg:justify-center lg:px-0')}>
      <Gamepad2 aria-hidden /> <span className="lg:sr-only">Games</span>
    </button>
  );
  /** A question's buttons (beside it on a wide screen, under it narrower) and what opens under it (Reject's reason, Edit). */
  const rowButtons = (q: BankQuestion) => {
    if (q.status === 'pending') {
      const asking = back?.where === q.id || editing === q.id;
      return (
          <Reveal open={!asking}>
            {/* Approve, Reject and ⋯ (Skip, Edit, How it plays) on one line: on a phone Approve and Reject share the width */}
            <div className="flex items-center gap-2 pb-1 lg:justify-end" data-tour={q.id === firstRow ? 'row' : undefined}>
              <div className="flex min-w-0 flex-1 gap-2 sm:flex-none">
                <button type="button" className={chip('approveSoft', 'flex-1 sm:flex-none')} onClick={() => act([q.id], 'approved')}><Check aria-hidden /> Approve</button>
                <button type="button" className={chip('rejectSoft', 'flex-1 sm:flex-none')} onClick={() => { setBack({ where: q.id, ids: [q.id] }); setReason(''); }}>Reject</button>
              </div>
              <DropdownMenu modal={false} onOpenChange={(o) => { if (o) warmGames(q, othersOf(q)); }}>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="More options for this question" title="More: skip, edit or see how it plays" className={cn(GHOST, 'size-9 justify-center px-0 hover:bg-muted data-[state=open]:bg-muted data-[state=open]:text-foreground [&_svg]:size-4')}>
                    <MoreHorizontal aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                {/* focus is not handed back to ⋯ when Edit opens, so the edit box keeps it */}
                <DropdownMenuContent align="end" className="min-w-52 [&_[role=menuitem]]:gap-2.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-warm-secondary" onCloseAutoFocus={(e) => e.preventDefault()}>
                  {canSkip && <DropdownMenuItem onSelect={() => skipQuestion(q.id)}><SkipForward aria-hidden /> Skip question</DropdownMenuItem>}
                  {canEdit && <DropdownMenuItem onSelect={() => { setBack(null); setEditing(q.id); }}><Pencil aria-hidden /> Edit question</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => openGames(q, othersOf(q))}><Gamepad2 aria-hidden /> See it in the games</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </Reveal>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <button type="button" className={chip('quiet', 'w-fit')} onClick={() => act([q.id], 'pending')}>Move to waiting</button>
        {gamesButton(q)}
      </div>
    );
  };
  const rowActions = (q: BankQuestion) => {
    if (q.status === 'pending') {
      return (
        <>
          {q.edited && editing !== q.id && <p className="pb-1 text-[12px] text-warm-meta">Edited</p>}
          {whyBox(q.id, [q.id])}
          <Reveal open={editing === q.id}>
            {shownEditing === q.id && <EditQuestion q={q} others={waitingIn(q.batch)} onSave={(e) => saveEdit(q, e)} onCancel={() => { draft.current = null; setEditing(null); }}
              onDraft={(start, text) => { draft.current = { id: q.id, start, text }; }} />}
          </Reveal>
        </>
      );
    }
    if (q.status !== 'rejected' && !q.edited) return null;
    return (
      <div className="flex flex-col gap-2 pb-1">
        {q.status === 'rejected' && <p className="rounded-xl bg-brand-subtle px-3 py-2 text-[13px] text-foreground"><b>Rejected:</b> {mark(q.note)}</p>}
        {q.edited && <span className="text-[12px] text-warm-meta">Edited before it was decided</span>}
      </div>
    );
  };

  // the person's batches, oldest first
  const byBatch = bank.batches
    .map((b) => ({ b, qs: shown.filter((q) => q.batch === b.id) }))
    .filter((x) => x.qs.length)
    .sort((x, y) => x.b.at.localeCompare(y.b.at) || x.b.id.localeCompare(y.b.id));
  /** How many batches the person still has to check: Get questions is out of the way until it is none. */
  const working = waitingBatches.length;

  /** A batch is one chapter: its name and where it sits (older batches that mix chapters just say how many). */
  const batchTitle = (qs: BankQuestion[]) => {
    const q = qs[0];
    const one = qs.every((x) => chapterKey(x) === chapterKey(q));
    const title = !one ? `${new Set(qs.map(chapterKey)).size} chapters` : [q.chapter_no !== null && `Chapter ${q.chapter_no}`, q.chapter].filter(Boolean).join(': ') || 'No chapter';
    const chips = one ? [q.board, q.class && `Class ${q.class}`, q.subject].filter(Boolean) as string[] : [];
    return { title, chips, one };
  };

  /** The first question of the first batch, for the tour to point at. */
  const firstRow = byBatch[0]?.qs[0]?.id;
  const page = tab === 'pending' ? null : pages[tab];
  const hint = canSeeAll && tab === 'rejected' && !noAllRejected.current ? 'Every rejected question on the team, with its reason.' : TABS.find((t) => t.key === tab)?.hint;

  return (
    <div className="flex flex-col gap-5">
      {saveError && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{saveError}</p>}
      {/* a later reload that failed (the first one shows its own page): what is on screen may be out of date */}
      {error && !saveError && (
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">
          <b>Couldn't check your batches with the database.</b> {error} <button type="button" className={LINKISH} onClick={load}>Try again</button>
        </p>
      )}

      {/* the tabs and Details on one line, a phone included (Details is its icon there) */}
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div role="tablist" aria-label="Questions" data-tour="tabs" className="relative flex min-w-0 items-center gap-1 overflow-x-auto rounded-full bg-muted p-1 [scrollbar-width:none] sm:w-fit [&::-webkit-scrollbar]:hidden">
          <SlidingPill active={tab} className="bg-card shadow-sm" />
          {TABS.map((t) => (
            <button key={t.key} id={`games-tab-${t.key}`} type="button" role="tab" aria-selected={tab === t.key} aria-controls="games-approve-panel" tabIndex={tab === t.key ? 0 : -1}
              onClick={() => selectTab(t.key)} onKeyDown={onTabKeyDown} data-pill={t.key}
              className={cn('relative z-[1] flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3 sm:px-4 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                tab === t.key ? 'text-foreground' : 'text-warm-secondary hover:text-foreground')}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <MyProgress target={target} checked={checked} api={api} />
        <button type="button" data-tour="details" aria-label="Details" title="Your details" className={cn(chip('card'), 'min-h-11 shrink-0 px-3 text-[14px] sm:px-4')} aria-haspopup="dialog" onClick={() => { setDetailsAuto(false); setDetailsOpen(true); }}>
          <SlidersHorizontal aria-hidden /> <span className="hidden sm:inline">Details</span>
        </button>
        </div>
      </div>

      {gotNote && <FadeAway key={gotNote} onGone={() => setGotNote('')}><p className="rounded-2xl bg-card px-4 py-3 text-center text-[14px] text-foreground ring-1 ring-border" role="status" aria-live="polite">{gotNote}</p></FadeAway>}
      {timedOut && (
        <FadeAway after={10_000} onGone={() => setTimedOut(false)}>
          <p className="rounded-2xl bg-brand-subtle px-4 py-3 text-center text-[14px] text-foreground" role="status">
            Your batches went back because the page was closed or left alone for a while. Press <b>Get questions</b> to fetch again. Questions you had already decided are kept.
          </p>
        </FadeAway>
      )}
      {/* words typed in an Edit box or a reason that a batch going back would have lost: kept until the person closes this */}
      {lost && (
        <div className="flex flex-col gap-3 rounded-2xl bg-brand-subtle p-4" role="alert" aria-label="Your words are kept">
          <p className="text-[14px] text-foreground">{unsavedMessage(lost)}</p>
          <textarea readOnly aria-label="Your words" rows={Math.min(10, lost.text.split('\n').length + 1)} value={lost.text} onFocus={(e) => e.currentTarget.select()}
            className={cn(FIELD, 'resize-y py-2 font-mono leading-relaxed sm:text-[14px]')} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={chip('brand')} onClick={() => { void copyText(lost.text).then((ok) => setLostCopied(ok)); }}>
              <Copy aria-hidden /> {lostCopied ? 'Copied' : 'Copy my words'}
            </button>
            <button type="button" className={chip('card')} onClick={() => setLost(null)}>Close</button>
          </div>
        </div>
      )}

      <QuestionGames />
      <Dialog open={detailsOpen} onOpenChange={(o) => { if (!o) wantGet.current = false; setDetailsOpen(o); }}>
        <Popup from={detailsAuto ? 'here' : 'button'} className="max-w-lg rounded-2xl bg-muted md:max-w-3xl">
          <DialogTitle className="pr-8">Your details</DialogTitle>
          <DialogDescription>Get questions gives you batches of your board, at or below your grade, with your subjects first. Asked once and kept on this device.</DialogDescription>
          <DetailsPanel initial={details} busy={getting} saveLabel={wantGet.current ? 'Save and get questions' : 'Save details'}
            boards={boardsOf(places)} grades={(b) => gradesOf(places, b)} subjects={(b, g) => subjectsOf(places, b, g)}
            onSave={saveMine} onCancel={() => { wantGet.current = false; setDetailsOpen(false); }} />
        </Popup>
      </Dialog>
      {tour && <Tour steps={APPROVE_TOUR} label="What each button does" onClose={closeTour} />}

      <Dialog open={dayDone !== null} onOpenChange={(o) => { if (!o) setDayDone(null); }}>
        <Popup from="slide" className="max-w-sm rounded-2xl bg-card text-center">
          <div aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-mint-solid text-[#06210F]"><Check className="size-7" strokeWidth={2.5} /></div>
          <DialogTitle className="pr-0 text-xl">That’s all for today</DialogTitle>
          <DialogDescription>You have checked your {plural(shownDayDone ?? 1, 'batch', 'batches')} for today. Come back tomorrow for more.</DialogDescription>
          <button type="button" className={btn('brand', 'w-full')} onClick={() => setDayDone(null)}>OK</button>
        </Popup>
      </Dialog>

      {/* nothing left on this board for their class and below: go to the board that has some, or leave it there (it grows in) */}
      <Dialog open={!!finished} onOpenChange={(o) => { if (!o) setFinished(null); }}>
        <Popup from="slide" className="max-w-sm rounded-2xl bg-card text-center">
          <div aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-mint-solid text-[#06210F]"><Check className="size-7" strokeWidth={2.5} /></div>
          <DialogTitle className="pr-0 text-xl">No more {shownFinished?.board} questions</DialogTitle>
          <DialogDescription>For Class {shownFinished?.d.grade} and below.{shownFinished?.next ? '' : ' Try again later.'}</DialogDescription>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            {shownFinished?.next ? (
              <>
                <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={() => { const f = finished; setFinished(null); if (f?.next) { setAsBoard(f.next); runClaim(f.d, f.next); } }}>Go to {shownFinished.next}?</button>
                <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => setFinished(null)}>Not now</button>
              </>
            ) : (
              <>
                <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={() => setFinished(null)}>OK</button>
                <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => { setFinished(null); wantGet.current = true; setDetailsAuto(false); setDetailsOpen(true); }}>Change details</button>
              </>
            )}
          </div>
        </Popup>
      </Dialog>

      <div ref={panel} role="tabpanel" id="games-approve-panel" aria-labelledby={`games-tab-${tab}`} className="flex flex-col gap-4">
        {tab === 'pending' && (
          <>
            {/* what they hold, in one line; or, with nothing to check, the main event: Get questions */}
            {working > 0 ? (
              <div data-tour="get" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
                <p data-tour="time" className="min-w-0 flex-1 basis-56 text-[14px] text-warm-secondary" title="They stay yours while this page is open and you are working">
                  <b className="font-semibold text-foreground">{plural(working, 'batch', 'batches')} to check</b> · Get questions comes back when {working === 1 ? "it's" : "they're"} done
                </p>
                <button type="button" className={cn(GHOST, 'ml-auto shrink-0')} onClick={returnAll} title="Give them all back for now">
                  <Undo2 aria-hidden /> Return all
                </button>
              </div>
            ) : getting ? (
              <div role="status" className="flex flex-col items-center gap-3 rounded-[24px] bg-muted px-6 py-12 text-center">
                <Loader2 className="size-7 animate-spin text-brand-deep motion-reduce:animate-none" aria-hidden />
                <p className="text-[15px] font-semibold text-foreground">Finding batches for you…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-5 rounded-[24px] bg-muted px-6 py-12 text-center sm:py-16">
                <div className="flex max-w-md flex-col gap-1.5">
                  <h2 className="text-xl font-semibold text-foreground">{didSome ? 'All checked. Nice work.' : 'Nothing to check yet'}</h2>
                  <p className="text-[14px] text-warm-secondary">{didSome ? 'Get your next batches.' : 'Get a few chapters that fit your board and class.'}</p>
                </div>
                <button type="button" data-tour="get" className={cn(btn('brand'), 'min-h-14 px-9 text-[17px] shadow-lg')} disabled={getting} onClick={getQuestions}>
                  <Inbox aria-hidden /> Get questions
                </button>
              </div>
            )}

            {byBatch.map(({ b, qs }, bi) => { const t = batchTitle(qs); return (
              <section key={b.id} aria-label={`Batch: ${t.title}`} className="animate-fade-slide-up flex flex-col gap-4 rounded-[24px] bg-card p-4 ring-1 ring-border sm:p-6">
                {/* one header: the chapter and where it sits on the left, the batch's actions on the right (Copy and Skip under ⋯) */}
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  <div data-tour={bi === 0 ? 'batch' : undefined} className="flex min-w-0 flex-col gap-2">
                    <h2 className="text-xl font-semibold leading-tight tracking-[-0.01em] text-foreground">{t.title}</h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {t.chips.map((c) => <span key={c} className="rounded-full bg-muted px-2.5 py-0.5 text-[12px] font-semibold text-warm-secondary">{c}</span>)}
                      <span className="text-[12px] text-warm-meta">Sent {when(b.at)}</span>
                      <span aria-live="polite" className="text-[12px] font-semibold text-success-subtle-text">{copied === b.id ? '· Copied' : ''}</span>
                    </div>
                  </div>
                  {back?.where !== `batch:${b.id}` && (
                    <div className="flex w-full items-center gap-2 sm:w-auto" data-tour={bi === 0 ? 'all' : undefined}>
                      <button type="button" className={btn('quiet', 'shrink-0 whitespace-nowrap text-destructive hover:text-destructive')} onClick={() => { setBack({ where: `batch:${b.id}`, ids: qs.map((q) => q.id) }); setReason(''); }}>Reject all</button>
                      <button type="button" className={btn('approve', 'flex-1 whitespace-nowrap px-5 sm:flex-none')} onClick={() => approveAll(b.id)}><Check aria-hidden /> Approve all {qs.length}</button>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <button type="button" aria-label="More options for this batch" title="Copy or skip this batch" className={cn(GHOST, 'size-11 shrink-0 justify-center px-0 data-[state=open]:bg-muted data-[state=open]:text-foreground [&_svg]:size-4')}>
                            <MoreHorizontal aria-hidden />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-52 [&_[role=menuitem]]:gap-2.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-warm-secondary">
                          <DropdownMenuItem onSelect={() => void copyBatch(b.id, qs)}><Copy aria-hidden /> Copy batch</DropdownMenuItem>
                          {canSkip && <DropdownMenuItem onSelect={() => setSkipAsk(b.id)}><SkipForward aria-hidden /> Skip batch</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
                {(() => { const left = allWaiting.filter((q) => q.batch === b.id).length; const size = sizeOf(b.id, left);
                  return <BatchProgress done={size - left} total={size} />; })()}
                {skipAsk === b.id && (
                  <div role="group" aria-label="Skip this batch?" className="flex flex-wrap items-center gap-2 rounded-2xl bg-muted px-4 py-3 text-[14px] text-foreground">
                    <p className="min-w-0 flex-1">Skip this batch? It goes to someone else, and you won't be given it again for {SKIP_DAYS / 7} weeks.</p>
                    <button type="button" className={chip('brand')} onClick={() => doSkip(b.id)}>Yes, skip it</button>
                    <button type="button" className={chip('card')} onClick={() => setSkipAsk(null)}>Keep it</button>
                  </div>
                )}
                {whyBox(`batch:${b.id}`, qs.map((q) => q.id))}
                <RowsTable rows={qs} keyOf={(q) => q.id} extra={rowActions} side={rowButtons} rowClass={rowClass} doubts={(q) => notesOf(q, qs)} onClearDoubts={(q) => clearNotes([q.id])} oneChapter={t.one} numberAll />
              </section>
            ); })}
          </>
        )}

        {tab !== 'pending' && (
          <>
            <div className="flex flex-wrap items-center gap-2 px-1">
              {hint && <p className="min-w-0 flex-1 basis-52 text-[13px] text-warm-secondary">{hint}</p>}
              {canSeeAll && tab === 'rejected' && (
                <button type="button" className={chip('card', 'ml-auto h-9 shrink-0 gap-1.5 px-3 text-[13px]')} disabled={copyingAll || (!noAllRejected.current && !pages.rejected.done)}
                  title="Copies each rejected question not copied before: its chapter code, the whole question and the reason. With the search open, only the ones it finds. They then move under Copied."
                  onClick={() => void copyAllRejected()}>
                  {copyingAll ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  Copy rejected
                </button>
              )}
              {shown.length > 0 && !search.open && (
                <button ref={searchButton} type="button" className={chip('card', cn(!(canSeeAll && tab === 'rejected') && 'ml-auto', 'size-9 shrink-0 justify-center px-0'))} aria-label={`Search your ${tab} questions`} title="Search"
                  onClick={() => setSearch({ open: true, text: '' })}>
                  <Search aria-hidden />
                </button>
              )}
              {search.open && (
                <div className={cn('games-search relative w-full sm:w-72', !(canSeeAll && tab === 'rejected') && 'ml-auto', searchShutting && 'games-search-shut')}>
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-warm-meta" />
                  <input autoFocus type="search" value={search.text} aria-label={`Search your ${tab} questions`} placeholder={`Search your ${tab} questions`} autoComplete="off" spellCheck={false}
                    onChange={(e) => setSearch({ open: true, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeSearch(); } }}
                    className={cn(FIELD, 'h-9 rounded-full pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden')} />
                  <button type="button" aria-label="Close search" className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-warm-secondary hover:bg-muted before:absolute before:-inset-2 before:content-['']"
                    onClick={closeSearch}>
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              )}
            </div>
            {shown.length ? (
              <section className="flex flex-col gap-3 rounded-[24px] bg-muted p-4 sm:p-6">
                {found && (
                  <p role="status" className="text-[13px] text-warm-secondary">
                    {found.length ? `${plural(found.length, 'question')} found.` : `None of your ${tab} questions has "${search.text.trim()}".`}
                    {page && !page.done && ' Only the ones loaded so far are searched: show older ones to search those too.'}
                  </p>
                )}
                {fresh.length > 0 && (
                  <ChapterList key={tab} questions={fresh} batches={bank.batches} rowActions={rowActions} rowButtons={rowButtons} rowClass={rowClass} searching={!!found} mark={mark}
                    download={tab === 'approved' && canDownload ? { busy: downloading, run: downloadChapter } : undefined} />
                )}
                {splitCopied && !fresh.length && done.length > 0 && !found && <p className="text-[13px] text-warm-secondary">Every rejected question has been copied for the AI. New ones show here.</p>}
                {done.length > 0 && (
                  <div data-copied className="flex flex-col gap-2">
                    <button type="button" aria-expanded={copiedOpen || !!found} onClick={() => setCopiedOpen((o) => !o)}
                      className="flex w-fit items-center gap-1.5 rounded-full px-1 py-1 text-[14px] font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                      Copied <span className="font-normal text-warm-secondary">{plural(done.length, 'question')}</span>
                      <ChevronDown className={cn('size-4 text-warm-secondary transition-transform duration-200', (copiedOpen || !!found) && 'rotate-180')} aria-hidden />
                    </button>
                    <Reveal open={copiedOpen || !!found}>
                      <p className="mb-2 text-[13px] text-warm-secondary">Already copied for the AI, or sent again since. Copy takes only the ones above.</p>
                      <ChapterList key="copied" questions={done} batches={bank.batches} rowActions={rowActions} rowButtons={rowButtons} rowClass={rowClass} searching={!!found} mark={mark} />
                    </Reveal>
                  </div>
                )}
                {page && !page.done && (
                  <button type="button" className={btn('card', 'w-fit')} disabled={page.loading} onClick={() => loadMore(tab as Decided)}>{page.loading ? 'Loading…' : `Show older ${tab} questions`}</button>
                )}
              </section>
            ) : page?.done ? (
              <Empty>{tab === 'approved' ? 'You have not approved any questions yet. When you do, they are listed here.' : 'You have not rejected any questions. When you do, they are listed here with your reason.'}</Empty>
            ) : page?.loading || !page?.started ? <Loading label={`Loading your ${tab} questions`} />
              : <Empty><button type="button" className={btn('dark')} onClick={() => loadMore(tab as Decided)}>Try again</button></Empty>}
          </>
        )}
      </div>
      <Dialog open={!!review} onOpenChange={(o) => { if (!o) closeReview(); }}>
        {shownReview && (() => {
          const rv = shownReview;
          const all = waitingIn(rv.batch);
          const flagged = flaggedIn(rv.batch).filter((q) => !rv.sent.includes(q.id));
          const phase = rv.phase === 'list' && !flagged.length && (rv.sent.length || rv.cleared.length) ? 'done' : rv.phase;
          const rest = all.filter((q) => !rv.sent.includes(q.id));
          const close = closeReview;
          const go = (more: Partial<Review>) => setReview((r) => r && { ...r, ...more });
          const undo = () => {
            clearNotes(rv.cleared, false);
            rv.undoSend?.();
            go({ phase: 'list', sent: [], cleared: [], undoSend: undefined });
          };
          const them = rv.n === 1 ? 'it' : 'them';
          return (
            <Popup className={cn('max-h-[90vh] overflow-y-auto rounded-2xl bg-card transition-[max-width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
              phase === 'list' ? 'max-w-3xl' : 'max-w-md')}>
              <Morph step={phase}>
                {phase === 'ask' ? (
                  <div className="flex flex-col gap-3">
                    <DialogTitle className="pr-8">{rv.n === 1 ? 'There is 1 flagged question' : `There are ${rv.n} flagged questions`} in this batch</DialogTitle>
                    <DialogDescription>
                      The page wasn't sure about something in {them} ("Please check"). Look at {them} first, or approve all {rv.total} as they are.
                    </DialogDescription>
                    <div className="flex flex-col gap-2 sm:flex-row-reverse">
                      <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={() => go({ phase: 'list' })}>View {them}</button>
                      <button type="button" className={btn('card', 'w-full sm:w-auto')} onClick={() => { act(all.map((q) => q.id), 'approved'); close(); }}>Approve all anyway</button>
                      <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={close}>Cancel</button>
                    </div>
                  </div>
                ) : phase === 'done' ? (
                  <div className="flex flex-col gap-3">
                    <DialogTitle className="pr-8">Flagged questions done</DialogTitle>
                    <DialogDescription asChild>
                      <div className="flex flex-col gap-1 text-[15px] text-foreground">
                        {rv.sent.length > 0 && <p><b>{plural(rv.sent.length, 'question')}</b> rejected</p>}
                        {rv.cleared.length > 0 && <p><b>{plural(rv.cleared.length, 'question')}</b> cleared</p>}
                      </div>
                    </DialogDescription>
                    <div className="flex flex-wrap gap-2">
                      {rest.length > 0
                        ? <button type="button" className={btn('approve')} onClick={() => { closeReview(); act(rest.map((q) => q.id), 'approved'); }}><Check aria-hidden /> Approve all {rest.length}</button>
                        : <button type="button" className={btn('dark')} onClick={close}>Done</button>}
                      <button type="button" className={btn('card')} onClick={undo}>Undo</button>
                    </div>
                  </div>
                ) : phase === 'why' ? (
                  <form className="flex flex-col gap-2" onSubmit={(e) => {
                    e.preventDefault();
                    if (!reviewWhy.trim()) return;
                    const ids = flagged.map((q) => q.id);
                    const undoSend = act(ids, 'rejected', reviewWhy, false);
                    go({ phase: 'done', sent: ids, undoSend });
                    setReviewWhy('');
                  }}>
                    <DialogTitle className="pr-8">Reject {plural(flagged.length, 'question')}</DialogTitle>
                    <DialogDescription>They are rejected together, with one reason.</DialogDescription>
                    <label htmlFor="review-why" className="text-[13px] font-semibold text-foreground">Why are {flagged.length === 1 ? 'it' : 'they'} being rejected? Reviewers see this in the Rejected tab.</label>
                    <textarea id="review-why" rows={3} maxLength={500} value={reviewWhy} autoFocus onChange={(e) => setReviewWhy(e.target.value)}
                      className={cn(FIELD, 'resize-y py-2')} placeholder="e.g. The answers don't fit the gap in the Fill sentences." />
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className={btn('reject')} disabled={!reviewWhy.trim()}>Reject {flagged.length}</button>
                      <button type="button" className={btn('card')} onClick={() => go({ phase: 'list' })}>Back</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-3">
                    <DialogTitle className="pr-8">{plural(flagged.length, 'flagged question')}</DialogTitle>
                    <DialogDescription>
                      From this batch of {all.length}. Clear a note when the question is fine (it comes back when the page is opened again), or reject them.
                    </DialogDescription>
                    <div className="max-h-[min(55vh,520px)] overflow-y-auto overscroll-contain rounded-2xl bg-muted p-3 sm:p-4">
                      <RowsTable rows={flagged} keyOf={(q) => q.id} doubts={(q) => notesOf(q, all)}
                        onClearDoubts={(q) => { clearNotes([q.id]); setReview((r) => r && { ...r, cleared: [...r.cleared, q.id] }); }} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btn('card')} onClick={() => { const ids = flagged.map((q) => q.id); clearNotes(ids); go({ phase: 'done', cleared: [...rv.cleared, ...ids] }); }}>Clear all</button>
                      <button type="button" className={btn('reject')} onClick={() => { setReviewWhy(''); go({ phase: 'why' }); }}>Reject all</button>
                    </div>
                  </div>
                )}
              </Morph>
            </Popup>
          );
        })()}
      </Dialog>
    </div>
  );
}

/** How many chapters the Approved and Rejected tabs show before "Show more chapters". */
const CHAPTERS_SHOWN = 10;

/**
 * Approved or rejected questions, one row per chapter (board, class, subject and chapter), the chapter changed most
 * recently first. A row opens to its questions, and, for approved questions, to a download of that chapter.
 */
function ChapterList({ questions, batches, rowActions, rowButtons, rowClass, searching, mark, download: dl }: {
  questions: BankQuestion[];
  batches: Batch[];
  rowActions: (q: BankQuestion) => ReactNode;
  rowButtons: (q: BankQuestion) => ReactNode;
  rowClass: (q: BankQuestion) => string;
  /** Showing what a search found: every chapter found is open, and each closes on its own. */
  searching?: boolean;
  /** Words drawn with what the search found highlighted. */
  mark?: (text: string) => ReactNode;
  download?: { busy: boolean; run: (chapterId: string, csv: boolean) => void };
}) {
  const [open, setOpen] = useState<string | null>(null); // one chapter open at a time
  const [shut, setShut] = useState<Set<string>>(new Set()); // searching: the chapters closed
  useEffect(() => { if (!searching) setShut(new Set()); }, [searching]);
  const [limit, setLimit] = useState(CHAPTERS_SHOWN);
  const sentAt = new Map(batches.map((b) => [b.id, b.at]));
  const groups = new Map<string, BankQuestion[]>();
  for (const q of questions) {
    const k = chapterKey(q);
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  // most recent first: when a question in it was last approved or rejected (or else sent)
  const latest = (qs: BankQuestion[]) => qs.reduce((m, q) => { const t = q.reviewedAt ?? sentAt.get(q.batch) ?? ''; return t > m ? t : m; }, '');
  const list = [...groups].map(([k, qs]) => ({ k, qs, at: latest(qs) })).sort((x, y) => y.at.localeCompare(x.at));
  const toggle = (k: string) => {
    if (searching) setShut((x) => { const y = new Set(x); if (!y.delete(k)) y.add(k); return y; });
    else setOpen((o) => (o === k ? null : k));
  };

  return (
    <>
      <ul className="flex flex-col gap-2">
        {list.slice(0, limit).map(({ k, qs, at }) => {
          const q0 = qs[0];
          const isOpen = searching ? !shut.has(k) : open === k;
          const title = [q0.chapter_no !== null && `Chapter ${q0.chapter_no}`, q0.chapter].filter(Boolean).join(': ') || 'No chapter';
          const meta = [q0.board, q0.class && `Class ${q0.class}`, q0.subject].filter(Boolean).join(' · ');
          return (
            <li key={k} className="rounded-2xl bg-card">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(k)}
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:p-4">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[12px] text-warm-meta">{meta}</span>
                  <b className="text-[15px] text-foreground">{mark ? mark(title) : title}</b>
                </span>
                <span className="text-[13px] text-warm-secondary">{plural(qs.length, 'question')}{at ? ` · ${when(at)}` : ''}</span>
                <ChevronDown className={cn('size-4 shrink-0 text-warm-secondary transition-transform duration-200', isOpen && 'rotate-180')} aria-hidden />
              </button>
              <Reveal open={isOpen}>
                <div className="flex flex-col gap-3 border-t border-border px-3 pb-3 pt-3 sm:px-4 sm:pb-4">
                  {dl && q0.chapter_id && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btn('card')} disabled={dl.busy} onClick={() => dl.run(q0.chapter_id!, true)}><Download aria-hidden /> Download this chapter (CSV)</button>
                      <button type="button" className={btn('card')} disabled={dl.busy} onClick={() => dl.run(q0.chapter_id!, false)}><Download aria-hidden /> JSON</button>
                    </div>
                  )}
                  <RowsTable rows={[...qs].sort((x, y) => (x.topic_no ?? 0) - (y.topic_no ?? 0) || x.question_no - y.question_no)} keyOf={(q) => q.id} extra={rowActions} side={rowButtons} rowClass={rowClass} oneChapter mark={mark} />
                </div>
              </Reveal>
            </li>
          );
        })}
      </ul>
      {list.length > limit && (
        <button type="button" className={btn('card', 'w-fit')} onClick={() => setLimit((n) => n + CHAPTERS_SHOWN)}>
          Show more chapters ({list.length - limit} more)
        </button>
      )}
    </>
  );
}

/** A text with what the search found highlighted. */
function Found({ text, typed }: { text: string; typed: string }) {
  return <>{searchParts(text, typed).map((p, i) => (p.hit ? <mark key={i} className="rounded-[3px] bg-yellow-200 px-px text-inherit dark:bg-yellow-500/35">{p.text}</mark> : p.text))}</>;
}

/** A batch's own progress: a thin line along its header that fills in green as its questions are decided ("4 of 12 done"). */
function BatchProgress({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  return (
    <div className="flex items-center gap-3" data-testid="batch-progress">
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label="Questions done in this batch" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full origin-left rounded-full bg-mint-solid transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${Math.min(1, done / total)})` }} />
      </div>
      <span className="shrink-0 text-[12px] tabular-nums text-warm-meta">{done} of {total} done</span>
    </div>
  );
}
