import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, Copy, Download, Inbox, SlidersHorizontal } from 'lucide-react';
import { nextTabKey } from '@/components/admin/AdminTabs';
import { APPROVED_PAGE, type GamesApi, type SaveResult } from '@/lib/games/api';
import { counts, setStatus, toCSV, toJSON, type Bank, type BankQuestion, type Batch, type Claim, type ListChapter, type ReviewerDetails, type Status } from '@/lib/games/rows';
import { boardsOf, gradesOf, readDetails, saveDetails, subjectsOf } from '@/lib/games/reviewer-details';
import { DetailsPanel } from './GetQuestions';
import { APPROVE_TOUR, Tour } from './Tour';
import { cn } from '@/lib/utils';
import { btn, chip, copyText, download, FIELD, offerUndo, plural, useEnter, useLatch, when } from './helpers';
import { Empty, Loading, LoadFailed, Morph, Reveal, RowsTable, SlidingPill } from './shared';
import { asText, doubts } from '@/lib/games/format';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/* Approve questions: batches sent from Write questions wait here until an HoD approves each question or sends it back
   with a reason the teacher sees. Approved questions go into the question bank the games use. Waiting questions show
   by batch. Approved and rejected ones show one row per chapter, the most recently changed first, 10 at a time; a row
   opens to its questions, and (admins, approved) to a download of that chapter. Waiting and rejected questions load at
   once; approved ones a page at a time, newest first, as they're needed. Every change is saved at
   once and can be undone for a few seconds. The database checks that the person is an HoD or admin on every call. */

const TABS: { key: Status; label: string }[] = [{ key: 'pending', label: 'Waiting' }, { key: 'approved', label: 'Approved' }, { key: 'rejected', label: 'Rejected' }];

/**
 * Questions whose "Please check" notes the HoD cleared (the cross): hidden until the page is opened again. Kept in this
 * page's memory only, never saved, so the notes come back on the next visit.
 */
const cleared = new Set<string>();

/** The flagged questions' box for one batch: looking at them, writing why they go back, or what was done. */
interface Review {
  batch: string;
  /** Asking first (Approve all on a flagged batch), the flagged questions, why they go back, or what was done. */
  phase: 'ask' | 'list' | 'why' | 'done';
  /** When it asked: how many were flagged, of how many waiting (kept, so the words don't change as it closes). */
  n: number; total: number;
  sent: string[]; cleared: string[]; undoSend?: () => void;
}

/** Adds questions (and their batches) the page doesn't have yet. */
const merge = (b: Bank, more: Bank): Bank => {
  const have = new Set(b.questions.map((q) => q.id));
  const batches = new Set(b.batches.map((x) => x.id));
  return { batches: [...b.batches, ...more.batches.filter((x) => !batches.has(x.id))], questions: [...b.questions, ...more.questions.filter((q) => !have.has(q.id))] };
};
/** Puts these questions back as they were. */
const restore = (b: Bank, qs: BankQuestion[]): Bank => ({ ...b, questions: b.questions.map((q) => qs.find((o) => o.id === q.id) ?? q) });

/** `onWaiting` puts the number waiting on the Approve link. `canDownload`: admins can download a chapter's approved questions. */
/** Renewing a hold: every 2 minutes while the page is visible and was used in the last 10; the database lets a hold go after 15 without. */
const BEAT_MS = 2 * 60_000;
const IDLE_MS = 10 * 60_000;
const TOUR_SEEN = 'games.approveTourSeen';
const DETAILS_ASKED = 'games.detailsAsked';
const flag = (key: string) => { try { return !!localStorage.getItem(key); } catch { return false; } };
const setFlag = (key: string) => { try { localStorage.setItem(key, '1'); } catch { /* private window: asked again next visit */ } };

export function ApproveQuestions({ api, onWaiting, canDownload, catalog, me, holdBack = false }: { api: GamesApi; onWaiting: (n: number) => void; canDownload: boolean;
  /** Dummy mode: the made-up waiting questions stay out of sight until Get questions has given the person some. */
  holdBack?: boolean;
  /** Who is looking: a member never approves or sends back their own questions (the database says the same). */
  me: { email: string; member: boolean };
  /** The fixed list of chapters, for the boards, grades and subjects in "Your details" (without it, what the questions here have). */
  catalog?: ListChapter[] }) {
  const [bank, setBank] = useState<Bank | null>(null); // the page's copy: waiting, rejected, and the approved pages loaded
  const [error, setError] = useState('');
  const [approvedTotal, setApprovedTotal] = useState<number | null>(null);
  // approved questions, a page at a time: `last` is the oldest one loaded, `done` when there are no older ones
  const [older, setOlder] = useState<{ started: boolean; loading: boolean; done: boolean; last?: BankQuestion }>({ started: false, loading: false, done: false });
  const [saveError, setSaveError] = useState('');
  const [tab, setTab] = useState<Status>('pending');
  const [back, setBack] = useState<{ where: string; ids: string[] } | null>(null); // the "why?" box that is open
  const [reason, setReason] = useState('');
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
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
  /** Get questions: who holds which waiting batch, the person's saved details, and the box and message around the button. */
  const [claims, setClaims] = useState<Claim[]>([]);
  const [details, setDetails] = useState<ReviewerDetails | null>(readDetails);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [getting, setGetting] = useState(false);
  const [gotNote, setGotNote] = useState('');
  /** Get questions was pressed before there were details: it goes on once they are saved. */
  const wantGet = useRef(false);
  useEffect(() => {
    if (!gotNote) return;
    const t = window.setTimeout(() => setGotNote(''), 8000);
    return () => window.clearTimeout(t);
  }, [gotNote]);
  /** The batches went back because the page was left alone or closed: said until the person fetches again. */
  const [timedOut, setTimedOut] = useState(false);
  /** The first-time tour of the buttons, shown once the first batches are in. */
  const [tour, setTour] = useState(false);
  const tourWanted = useRef(false);
  const closeTour = useCallback(() => { setTour(false); setFlag(TOUR_SEEN); }, []);
  /** What the page holds right now, for the timer that renews the person's batches (which must not be restarted by every change). */
  const latest = useRef<{ mine: string[]; waiting: Set<string> }>({ mine: [], waiting: new Set() });
  latest.current = { mine: claims.filter((k) => k.mine).map((k) => k.batch), waiting: new Set((bank?.questions ?? []).filter((q) => q.status === 'pending').map((q) => q.batch)) };

  const recountApproved = useCallback(() => { api.approvedCount().then(setApprovedTotal, () => {}); }, [api]);
  /** Loads the waiting and rejected questions afresh (keeping the old ones on screen until they arrive). */
  const load = useCallback(() => {
    setError('');
    // the approved pages start again once the new list is in
    api.loadForHod().then((b) => { setBank(b); setOlder({ started: false, loading: false, done: false }); onWaiting(counts(b).pending); }, (e: Error) => setError(e.message));
    api.loadClaims().then(setClaims, () => setClaims([])); // before Get questions is installed this fails: nobody holds anything
    recountApproved();
  }, [api, recountApproved, onWaiting]);
  useEffect(load, [load]);

  // Renew the person's hold while they are here and working; let it go when they are not (tab hidden or untouched for a while):
  // the batches then go back to the pool, and the person is told to fetch again. Closing the tab gives them back at once when it can.
  const holding = claims.some((k) => k.mine);
  useEffect(() => {
    if (!holding) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const beat = (force: boolean) => {
      if (!force && (document.hidden || Date.now() - last > IDLE_MS)) return;
      api.keepClaims().then((held) => {
        if (!latest.current.mine.some((id) => !held.includes(id) && latest.current.waiting.has(id))) return;
        setTimedOut(true);
        load();
      }, () => {});
    };
    const timer = window.setInterval(() => beat(false), BEAT_MS);
    const back = () => { if (!document.hidden) beat(true); }; // back after a while: find out at once whether they lapsed
    document.addEventListener('visibilitychange', back);
    const leave = () => { void api.releaseClaims().catch(() => {}); };
    window.addEventListener('pagehide', leave);
    return () => {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, touch);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pagehide', leave);
    };
  }, [holding, api, load]);

  // the first time after the update, with no details yet: the Details popup opens by itself, once
  useEffect(() => {
    if (!bank || details || flag(DETAILS_ASKED)) return;
    setFlag(DETAILS_ASKED);
    setDetailsOpen(true);
  }, [bank, details]);

  // dummy mode: the count on the tab and the Waiting tab are only what this person was given
  useEffect(() => {
    if (!holdBack || !bank) return;
    const own = new Set(bank.batches.filter((b) => !!me.email && b.email.toLowerCase() === me.email.toLowerCase()).map((b) => b.id));
    onWaiting(bank.questions.filter((q) => q.status === 'pending' && (own.has(q.batch) || claims.some((k) => k.mine && k.batch === q.batch))).length);
  }, [holdBack, bank, claims, onWaiting, me.email]);

  // the first time batches are in: what each button does
  useEffect(() => {
    if (!tourWanted.current || getting || !bank || !holding) return;
    // the flag goes down only when the tour opens: a reload of the list in the meantime restarts this wait
    const t = window.setTimeout(() => { tourWanted.current = false; setTour(true); }, 450);
    return () => window.clearTimeout(t);
  }, [getting, bank, holding]);

  /** The next page of approved questions (the first when the Approved tab opens). */
  const loadOlder = () => {
    setOlder((o) => ({ ...o, started: true, loading: true }));
    api.loadApproved(older.last).then((page) => {
      setBank((b) => b && merge(b, page));
      setOlder({ started: true, loading: false, done: page.questions.length < APPROVED_PAGE, last: page.questions.at(-1) ?? older.last });
    }, (e: Error) => {
      setOlder((o) => ({ ...o, loading: false }));
      setSaveError(`Couldn't load the approved questions: ${e.message}`);
    });
  };
  useEffect(() => { if (tab === 'approved' && bank && !older.started) loadOlder(); });

  /** When a save fails, say so and show what the database really holds. */
  const failed = (e: unknown) => {
    setSaveError(`That change wasn't saved: ${(e as Error).message}`);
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

  const selectTab = (t: Status) => { setTab(t); setBack(null); };
  const runClaim = (d: ReviewerDetails) => {
    setGetting(true);
    setGotNote('');
    setTimedOut(false);
    setSaveError('');
    api.claimBatches(d, 3).then((r) => {
      selectTab('pending');
      if (r.claimed.length && !flag(TOUR_SEEN)) tourWanted.current = true;
      load();
      setGotNote(r.claimed.length
        ? `You got ${plural(r.claimed.length, 'batch', 'batches')}. ${r.claimed.length === 1 ? 'It is' : 'They are'} at the top of Waiting.`
        : r.holding.length ? `You still have ${plural(r.holding.length, 'batch', 'batches')} to check. Get questions comes back when ${r.holding.length === 1 ? 'it is' : 'they are'} all decided.` : 'No waiting batch fits your details right now. Try again later.');
    }, (e: Error) => {
      setSaveError(/claim_batches|does not exist|schema cache/i.test(e.message) ? "Get questions isn't set up on the database yet. Ask the moderator to run its SQL file." : e.message);
    }).finally(() => setGetting(false));
  };
  const getQuestions = () => {
    if (details) runClaim(details);
    else { wantGet.current = true; setDetailsOpen(true); }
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
    return error ? <LoadFailed what="The questions" error={error} onRetry={refresh} /> : <Loading label="Loading the questions" />;
  }

  const mineIds = new Set(claims.filter((k) => k.mine).map((k) => k.batch));
  /** How many of the person's batches still have a question waiting: Get questions is out of the way until it is none. */
  const working = [...mineIds].filter((id) => bank.questions.some((q) => q.batch === id && q.status === 'pending')).length;
  /** What the page shows: in dummy mode, the made-up waiting questions only once Get questions has given them to the person (what they wrote and sent themselves always shows). */
  const ownBatch = (batch: string) => !!me.email && bank.batches.find((b) => b.id === batch)?.email.toLowerCase() === me.email.toLowerCase();
  const visible: Bank = holdBack ? { ...bank, questions: bank.questions.filter((q) => q.status !== 'pending' || mineIds.has(q.batch) || ownBatch(q.batch)) } : bank;
  const c = { ...counts(visible), approved: approvedTotal ?? counts(visible).approved };
  const claimOf = new Map(claims.map((k) => [k.batch, k]));
  /** Who a batch is with, when it isn't the person (and they can't step in as an admin). */
  const lockedBy = (batch: string) => { const k = claimOf.get(batch); return k && !k.mine && !canDownload ? k.reviewer : null; };
  /** A member's own batch: someone else checks it. */
  const isOwn = (batch: string) => me.member && !!me.email && bank.batches.find((b) => b.id === batch)?.email.toLowerCase() === me.email.toLowerCase();
  const blocked = (batch: string) => !!lockedBy(batch) || isOwn(batch);
  const places = catalog?.length ? catalog : bank.questions;

  /** The counts that come back with every saved change. */
  const recounted = (r: Pick<SaveResult, 'waiting' | 'approved'>) => { if (!holdBack) onWaiting(r.waiting); setApprovedTotal(r.approved); };

  /** Rows fade out, then move, and the change is saved; every action can be undone for a few seconds. */
  /** `toast`: offer Undo in a toast (not when the flagged box offers its own). */
  const act = (ids: string[], status: Status, note = '', toast = true) => {
    // a batch Get questions gave to someone else is theirs to check (an admin can still step in; the database says the same)
    if (ids.some((id) => isOwn(bank.questions.find((q) => q.id === id)?.batch ?? ''))) { setSaveError("You can't approve or reject your own questions. Someone else checks them."); return () => {}; }
    const withOther = ids.map((id) => lockedBy(bank.questions.find((q) => q.id === id)?.batch ?? '')).find(Boolean);
    if (withOther) { setSaveError(`These questions are with ${withOther} to check.`); return () => {}; }
    const before = bank;
    const old = before.questions.filter((q) => ids.includes(q.id));
    setBack(null);
    setReason('');
    setSaveError('');
    setLeaving(new Set(ids));
    setTimeout(() => {
      setBank((b) => setStatus(b ?? before, ids, status, note, new Date().toISOString()));
      setLeaving(new Set());
    }, 220);
    // after the row has left: questions that stayed rejected (the same question was sent again) come back
    const left = new Promise((done) => setTimeout(done, 240));
    Promise.all([api.saveStatus(ids, status, note), left]).then(([r]) => {
      recounted(r);
      const kept = old.filter((q) => r.skipped.includes(q.id));
      if (!kept.length) return;
      setBank((b) => b && restore(b, kept));
      setSaveError(`${plural(kept.length, 'question')} stayed rejected: the same question was sent again and is already waiting or approved.`);
    }, failed);
    const did = status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'moved to waiting';
    const undo = () => {
      setBank(before);
      // put each question back as it was (rejected questions keep their own reason), one group after another, so
      // the counts from the last one are the final counts
      const groups = new Map<string, BankQuestion[]>();
      for (const q of old) groups.set(`${q.status}\u0000${q.note}`, [...(groups.get(`${q.status}\u0000${q.note}`) ?? []), q]);
      [...groups.values()].reduce<Promise<SaveResult | null>>((done, qs) => done.then(() => api.saveStatus(qs.map((q) => q.id), qs[0].status, qs[0].note)), Promise.resolve(null))
        .then((r) => r && recounted(r), failed);
    };
    if (toast) offerUndo(`${plural(ids.length, 'question')} ${did}`, undo);
    return undo;
  };

  /** A question's "Please check" notes, unless the HoD cleared them; `qs` its batch, for notes that compare questions. */
  const notesOf = (q: BankQuestion, qs: BankQuestion[]) => (cleared.has(q.id) ? [] : doubts(q, qs));
  const clearNotes = (ids: string[], on = true) => { for (const id of ids) { if (on) cleared.add(id); else cleared.delete(id); } setNotesTick((n) => n + 1); };
  const waitingIn = (batch: string) => bank.questions.filter((q) => q.batch === batch && q.status === 'pending');
  const flaggedIn = (batch: string) => { const qs = waitingIn(batch); return qs.filter((q) => notesOf(q, qs).length); };
  /** "Approve all": straight away, unless some of the batch is flagged. */
  const approveAll = (batch: string) => {
    const flagged = flaggedIn(batch).length;
    if (flagged) { setReviewWhy(''); setReview({ batch, phase: 'ask', n: flagged, total: waitingIn(batch).length, sent: [], cleared: [] }); }
    else act(waitingIn(batch).map((q) => q.id), 'approved');
  };
  const copyBatch = async (batch: string, qs: BankQuestion[]) => {
    if (!(await copyText(asText(qs)))) { setSaveError("Couldn't copy the batch. Select the questions and copy them instead."); return; }
    setCopied(batch);
    window.setTimeout(() => setCopied((c) => (c === batch ? null : c)), 1800);
  };

  const shown = visible.questions.filter((q) => q.status === tab);
  const rowClass = (q: BankQuestion) => (leaving.has(q.id) ? 'opacity-0' : '');

  /** The "why are these being rejected?" box, under a row or a batch. */
  const whyBox = (where: string, ids: string[]) => (
    <Reveal open={back?.where === where}>
    <form className="mt-2 flex flex-col gap-2 rounded-2xl bg-muted p-3" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) act(ids, 'rejected', reason); }}>
      <label htmlFor={`why-${where}`} className="text-[13px] font-semibold text-foreground">Why {ids.length > 1 ? 'are these' : 'is this'} being rejected? Reviewers see this in the Rejected tab.</label>
      <textarea id={`why-${where}`} rows={2} maxLength={500} value={reason} autoFocus onChange={(e) => setReason(e.target.value)}
        className={cn(FIELD, 'resize-y py-2')} placeholder="e.g. The answer should be Rusting, not Rust." />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={chip('reject')} disabled={!reason.trim()}>Reject</button>
        <button type="button" className={chip('card')} onClick={() => setBack(null)}>Cancel</button>
      </div>
    </form>
    </Reveal>
  );

  const rowActions = (q: BankQuestion) => {
    if (q.status === 'pending') {
      const asking = back?.where === q.id;
      return (
        <>
          <Reveal open={!asking}>
            <div className="flex flex-wrap gap-2 pb-1" data-tour={q.id === firstRow ? 'row' : undefined}>
              <button type="button" className={chip('approve')} onClick={() => act([q.id], 'approved')}><Check aria-hidden /> Approve</button>
              <button type="button" className={chip('reject')} onClick={() => { setBack({ where: q.id, ids: [q.id] }); setReason(''); }}>Reject</button>
            </div>
          </Reveal>
          {whyBox(q.id, [q.id])}
        </>
      );
    }
    return (
      <div className="flex flex-col gap-2 pb-1">
        {q.status === 'rejected' && <p className="rounded-xl bg-brand-subtle px-3 py-2 text-[13px] text-foreground"><b>Rejected:</b> {q.note}</p>}
        <button type="button" className={chip('quiet', 'w-fit')} onClick={() => act([q.id], 'pending')}>Move to waiting</button>
      </div>
    );
  };

  const byBatch = bank.batches
    .map((b) => ({ b, qs: shown.filter((q) => q.batch === b.id) }))
    .filter((x) => x.qs.length)
    // theirs first, then the ones nobody holds, then the ones with others; newest first within each
    .sort((x, y) => { const rank = (id: string) => { const k = claimOf.get(id); return k?.mine ? 0 : k || isOwn(id) ? 2 : 1; }; return rank(x.b.id) - rank(y.b.id) || y.b.at.localeCompare(x.b.at); });

  /** A batch is one chapter: its name and where it sits (older batches that mix chapters just say how many). */
  const batchTitle = (qs: BankQuestion[]) => {
    const key = (q: BankQuestion) => q.chapter_id ?? `${q.board}|${q.class}|${q.subject}|${q.chapter_no}|${q.chapter}`;
    const q = qs[0];
    const one = qs.every((x) => key(x) === key(q));
    const title = !one ? `${new Set(qs.map(key)).size} chapters` : [q.chapter_no !== null && `Chapter ${q.chapter_no}`, q.chapter].filter(Boolean).join(': ') || 'No chapter';
    const meta = one ? [q.board, q.class && `Class ${q.class}`, q.subject].filter(Boolean).join(' · ') : '';
    return { title, meta, one };
  };

  /** The first question of the first batch, for the tour to point at (when its buttons are there). */
  const firstRow = byBatch[0] && !blocked(byBatch[0].b.id) ? byBatch[0].qs[0]?.id : undefined;

  return (
    <div className="flex flex-col gap-4">
      {saveError && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{saveError}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="tablist" aria-label="Questions" data-tour="tabs" className="relative flex max-w-full flex-wrap items-center gap-1 rounded-[20px] bg-muted p-1 sm:w-fit sm:rounded-full">
        <SlidingPill active={tab} className="bg-card shadow-sm" />
        {TABS.map((t) => (
          <button key={t.key} id={`games-tab-${t.key}`} type="button" role="tab" aria-selected={tab === t.key} aria-controls="games-approve-panel" tabIndex={tab === t.key ? 0 : -1}
            onClick={() => selectTab(t.key)} onKeyDown={onTabKeyDown} data-pill={t.key}
            className={cn('relative z-[1] flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              tab === t.key ? 'text-foreground' : 'text-warm-secondary hover:text-foreground')}>
            {t.label}
            <span className={cn('inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-full px-[5px] text-[11px] font-bold tabular-nums',
              t.key === 'pending' && c.pending > 0 ? 'bg-brand text-brand-foreground' : 'bg-card text-warm-secondary')}>{c[t.key]}</span>
          </button>
        ))}
      </div>
      <button type="button" data-tour="details" className={cn(chip('card'), 'min-h-11 px-4 text-[14px]')} aria-haspopup="dialog" onClick={() => setDetailsOpen(true)}>
        <SlidersHorizontal aria-hidden /> Details
      </button>
      </div>

      {/* the main event: Get questions, in the middle */}
      <div className="flex flex-col items-center gap-2 py-2 text-center">
        {/* Get questions comes back only when everything they were given is decided */}
        {!working && (
          <button type="button" data-tour="get" className={cn(btn('brand'), 'min-h-14 px-9 text-[17px] shadow-lg')} disabled={getting} onClick={getQuestions}>
            <Inbox aria-hidden /> {getting ? 'Getting…' : 'Get questions'}
          </button>
        )}
        <p data-tour={working ? 'get' : 'time'} className="max-w-sm text-[13px] text-warm-secondary">
          {working
            ? `You have ${plural(working, 'batch', 'batches')} to check. Get questions comes back when every question in ${working === 1 ? 'it is' : 'them are'} decided. They stay yours while this page is open and you are working.`
            : 'Be given a few batches to check. They stay yours while this page is open.'}
        </p>
      </div>
      {gotNote && <p className="rounded-2xl bg-card px-4 py-3 text-center text-[14px] text-foreground" role="status" aria-live="polite">{gotNote}</p>}
      {timedOut && (
        <p className="rounded-2xl bg-brand-subtle px-4 py-3 text-center text-[14px] text-foreground" role="status">
          Your batches went back because the page was closed or left alone for a while. Press <b>Get questions</b> to fetch again. Questions you had already decided are kept.
        </p>
      )}

      <Dialog open={detailsOpen} onOpenChange={(o) => { if (!o) wantGet.current = false; setDetailsOpen(o); }}>
        <DialogContent className="max-w-lg rounded-2xl bg-muted md:max-w-3xl">
          <DialogTitle className="pr-8">Your details</DialogTitle>
          <DialogDescription>Get questions gives you batches of your board, at or below your grade, with your subjects first. Asked once and kept on this device.</DialogDescription>
          <DetailsPanel initial={details} busy={getting} saveLabel={wantGet.current ? 'Save and get questions' : 'Save details'}
            boards={boardsOf(places)} grades={(b) => gradesOf(places, b)} subjects={(b, g) => subjectsOf(places, b, g)}
            onSave={saveMine} onCancel={() => { wantGet.current = false; setDetailsOpen(false); }} />
        </DialogContent>
      </Dialog>
      {tour && <Tour steps={APPROVE_TOUR} label="What each button does" onClose={closeTour} />}

      <div ref={panel} role="tabpanel" id="games-approve-panel" aria-labelledby={`games-tab-${tab}`} className="flex flex-col gap-3">
        {tab === 'pending' && (byBatch.length ? byBatch.map(({ b, qs }, bi) => { const t = batchTitle(qs); return (
          <section key={b.id} aria-label={`Batch: ${t.title}`} className="animate-fade-slide-up flex flex-col gap-2 rounded-[24px] bg-muted p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div data-tour={bi === 0 ? 'batch' : undefined}>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-bold text-foreground">{t.title}</h2>
                  {isOwn(b.id) && <span className="rounded-full bg-card px-2.5 py-0.5 text-[12px] font-bold text-warm-secondary">Yours: someone else checks it</span>}
                  {claimOf.get(b.id) && (
                    <span className={cn('rounded-full px-2.5 py-0.5 text-[12px] font-bold', claimOf.get(b.id)!.mine ? 'bg-brand text-brand-foreground' : 'bg-card text-warm-secondary')}>
                      {claimOf.get(b.id)!.mine ? 'Yours' : `With ${claimOf.get(b.id)!.reviewer}`}
                    </span>
                  )}
                  <button type="button" className={chip('card')} onClick={() => void copyBatch(b.id, qs)} aria-live="polite">
                    {copied === b.id ? <><Check aria-hidden /> Copied</> : <><Copy aria-hidden /> Copy batch</>}
                  </button>
                </div>
                <p className="text-[12px] text-warm-meta">{[t.meta, plural(qs.length, 'question'), `Sent ${when(b.at)}`].filter(Boolean).join(' · ')}</p>
              </div>
              {back?.where !== `batch:${b.id}` && !blocked(b.id) && (
                <div className="flex flex-wrap gap-2" data-tour={bi === 0 ? 'all' : undefined}>
                  <button type="button" className={btn('approve')} onClick={() => approveAll(b.id)}><Check aria-hidden /> Approve all {qs.length}</button>
                  <button type="button" className={btn('reject')} onClick={() => { setBack({ where: `batch:${b.id}`, ids: qs.map((q) => q.id) }); setReason(''); }}>Reject all</button>
                </div>
              )}
            </div>
            {whyBox(`batch:${b.id}`, qs.map((q) => q.id))}
            <div className="rounded-2xl bg-card p-3 sm:p-4">
              <RowsTable rows={qs} keyOf={(q) => q.id} extra={blocked(b.id) ? undefined : rowActions} rowClass={rowClass} doubts={(q) => notesOf(q, qs)} onClearDoubts={(q) => clearNotes([q.id])} oneChapter={t.one} />
            </div>
          </section>
        ); }) : (
          <Empty>
            {holdBack ? <p>Nothing here yet. Press <b>Get questions</b> to be given a few batches to check.</p> : <p>Nothing is waiting. Press <b>Get questions</b> to look for more.</p>}
          </Empty>
        ))}

        {tab !== 'pending' && (shown.length ? (
          <section className="flex flex-col gap-3 rounded-[24px] bg-muted p-4 sm:p-6">
            <ChapterList key={tab} questions={shown} batches={bank.batches} rowActions={rowActions} rowClass={rowClass}
              download={tab === 'approved' && canDownload ? { busy: downloading, run: downloadChapter } : undefined} />
            {tab === 'approved' && !older.done && (
              <button type="button" className={btn('card', 'w-fit')} disabled={older.loading} onClick={loadOlder}>{older.loading ? 'Loading…' : 'Show older approved questions'}</button>
            )}
          </section>
        ) : (
          tab === 'rejected' || older.done ? <Empty>{tab === 'approved' ? 'No approved questions yet.' : 'Nothing has been rejected.'}</Empty>
            : older.loading || !older.started ? <Loading label="Loading the approved questions" />
            : <Empty><button type="button" className={btn('dark')} onClick={loadOlder}>Try again</button></Empty>
        ))}
      </div>
      {/* closed with questions just rejected: the box's own Undo goes with it, so the usual toast offers it instead */}
      <Dialog open={!!review} onOpenChange={(o) => {
        if (o) return;
        if (review?.undoSend && review.sent.length) offerUndo(`${plural(review.sent.length, 'question')} rejected`, review.undoSend);
        setReview(null);
      }}>
        {shownReview && (() => {
          const rv = shownReview;
          const batch = bank.batches.find((x) => x.id === rv.batch);
          const all = waitingIn(rv.batch);
          const flagged = flaggedIn(rv.batch).filter((q) => !rv.sent.includes(q.id));
          const phase = rv.phase === 'list' && !flagged.length && (rv.sent.length || rv.cleared.length) ? 'done' : rv.phase;
          const rest = all.filter((q) => !rv.sent.includes(q.id));
          const close = () => {
            if (rv.undoSend && rv.sent.length) offerUndo(`${plural(rv.sent.length, 'question')} rejected`, rv.undoSend);
            setReview(null);
          };
          const go = (more: Partial<Review>) => setReview((r) => r && { ...r, ...more });
          const undo = () => {
            clearNotes(rv.cleared, false);
            rv.undoSend?.();
            go({ phase: 'list', sent: [], cleared: [], undoSend: undefined });
          };
          const them = rv.n === 1 ? 'it' : 'them';
          return (
            <DialogContent className={cn('max-h-[90vh] overflow-y-auto rounded-2xl bg-card transition-[max-width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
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
                        ? <button type="button" className={btn('approve')} onClick={() => { act(rest.map((q) => q.id), 'approved'); setReview(null); }}><Check aria-hidden /> Approve all {rest.length}</button>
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
                    <DialogDescription>They go back to {batch?.by ?? 'the teacher'} together, with one reason.</DialogDescription>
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
                      From {batch?.by ?? 'this'}'s batch of {all.length}. Clear a note when the question is fine (it comes back when the page is opened again), or send them back.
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
            </DialogContent>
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
function ChapterList({ questions, batches, rowActions, rowClass, download: dl }: {
  questions: BankQuestion[];
  batches: Batch[];
  rowActions: (q: BankQuestion) => ReactNode;
  rowClass: (q: BankQuestion) => string;
  download?: { busy: boolean; run: (chapterId: string, csv: boolean) => void };
}) {
  const [open, setOpen] = useState<string | null>(null); // one chapter open at a time
  const [limit, setLimit] = useState(CHAPTERS_SHOWN);
  const sentAt = new Map(batches.map((b) => [b.id, b.at]));
  const groups = new Map<string, BankQuestion[]>();
  for (const q of questions) {
    const k = q.chapter_id ?? [q.board, q.class, q.subject, q.chapter_no, q.chapter].join('|');
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  // most recent first: when a question in it was last approved or rejected (or else sent)
  const latest = (qs: BankQuestion[]) => qs.reduce((m, q) => { const t = q.reviewedAt ?? sentAt.get(q.batch) ?? ''; return t > m ? t : m; }, '');
  const list = [...groups].map(([k, qs]) => ({ k, qs, at: latest(qs) })).sort((x, y) => y.at.localeCompare(x.at));
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));

  return (
    <>
      <ul className="flex flex-col gap-2">
        {list.slice(0, limit).map(({ k, qs, at }) => {
          const q0 = qs[0];
          const isOpen = open === k;
          const title = [q0.chapter_no !== null && `Chapter ${q0.chapter_no}`, q0.chapter].filter(Boolean).join(': ') || 'No chapter';
          const meta = [q0.board, q0.class && `Class ${q0.class}`, q0.subject].filter(Boolean).join(' · ');
          return (
            <li key={k} className="rounded-2xl bg-card">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(k)}
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:p-4">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[12px] text-warm-meta">{meta}</span>
                  <b className="text-[15px] text-foreground">{title}</b>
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
                  <RowsTable rows={[...qs].sort((x, y) => (x.topic_no ?? 0) - (y.topic_no ?? 0) || x.question_no - y.question_no)} keyOf={(q) => q.id} extra={rowActions} rowClass={rowClass} oneChapter />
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
