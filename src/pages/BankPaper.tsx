import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, Flag, Search } from 'lucide-react';

import { Footer } from '@/components/Footer';
import { DisclaimerStrip } from '@/components/papers/disclaimer-strip';
import { PaperDisclaimerDialog } from '@/components/papers/paper-disclaimer-dialog';
import { PaperShareLock, paperLockClass } from '@/components/papers/paper-share-lock';
import { CaptureShield } from '@/components/CaptureShield';
import { MorePapers } from '@/components/papers/more-papers';
import { MathText } from '@/components/papers/math-text';
import { usePageMeta } from '@/hooks/usePageMeta';
import { marksFact, readPrintedMax } from '@/lib/printed-max-marks';
import { useAuth } from '@/lib/auth-context';
import { GateSheet } from '@/components/auth/gate-sheet';
import { PaperTutorLink } from '@/components/papers/paper-tutor-link';
import { recordPaperTutorLinkClicked } from '@/lib/paper-funnel';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import { reportLoadError } from '@/lib/load-error';
import { paperTeacherPath } from '@/lib/paper-teacher-path';
import { countNoun } from '@/lib/count-noun';
import { readPaperBackFrom } from '@/lib/paper-back';
import { figureBox } from '@/lib/figure-box';
import { displayOptions, displayQuestionText } from '@/lib/question-display';
import { bankSubjectToSite } from '@/lib/subject-vocabulary';
import { paperSourceName } from '@/lib/school-display';
import { NOT_FOUND_TITLE, NOT_FOUND_DESCRIPTION } from '@/lib/not-found-copy';
import NotFound from '@/pages/NotFound';
import { buildPaperSeo } from '@/lib/paper-seo';

import {
  resolveDisplayNumber, showQuestionInstructions,
  marksShownInText as marksInText, showSuggestedTime, sectionHeadings, alternativeRuns,
  alternativeFollowerIds, subPartsOf, topLevelIds, formatPaperTime, paperHeaderLines,
} from '@/lib/bank-paper-display';
import { displayBodyWithoutDuplicateNumber } from '@/lib/checker-body';
import { qtypeLabel } from '@/lib/qtype-label';
import { questionMatchesSearch, searchableCount } from '@/lib/bank-question-search';
import { DebugId } from '@/components/DebugId';
import { HeldQuestionCard } from '@/components/papers/held-question-card';
import {
  PaperSurface, PaperHeader, SectionTitle, OrDivider,
  QuestionRow, OptionList, QuestionMeta,
} from '@/components/papers/printed-paper';

import {
  loadPaper, loadPaperQuestions, loadPaperVisibleCount, peekPaper, peekPaperQuestions, hasYear, paperTitle,
  type BankPaper as BankPaperMeta, type BankQuestion,
} from '@/lib/question-bank';

const CONTAINER = 'mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8';

/* One paper from the question bank, at its own /past-papers/:id.

   Same address space and the same dark chrome as the PDF reader (S5/RD-002):
   App's paper route dispatches here on the bank's 6-hex ids and there on the
   database's UUIDs. What differs is the sheet: this paper has structured
   questions, so it renders them with their marks, chapters and figures.

   Reading a 40-question paper is a long scroll, so the things you steer with
   stay put: the back bar, the paper's identity, the search and the chapter
   chips are one sticky block at the top, and only the questions move.

   Question text is rendered verbatim, byte-exact from the source, never
   cleaned or retyped. */

/**
 * The inline report form, opened from a question's own Flag chip.
 *
 * Submitting writes a row to `question_reports` rather than opening a
 * WhatsApp draft: the report stays in the product, where it can be queued
 * and moderated, and a reader without WhatsApp can still file one. Works
 * signed out — reporter_id is recorded only when there is a session, which
 * is exactly what the table's insert policy permits.
 */
function QuestionReport({
  questionId,
  paperId,
  onDone,
}: {
  questionId: string;
  paperId: string;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  // The confirmation lingers for a moment, then closes the form. If the reader
  // opens a report on another question in that window this component unmounts,
  // and the timer must go with it or it would close the form they just opened.
  const doneTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(doneTimer.current), []);

  async function submit() {
    if (state === 'sending') return;
    setState('sending');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const { error } = await supabase.from('question_reports').insert({
        question_id: questionId,
        paper_id: paperId,
        note: note.trim() ? note.trim().slice(0, 1000) : null,
        reporter_id: sessionData.session?.user.id ?? null,
      });
      if (error) throw error;
    } catch (error) {
      logger.error('question report failed', error);
      setState('error');
      return;
    }
    setState('sent');
    // Left on screen briefly so the confirmation is actually read.
    doneTimer.current = window.setTimeout(onDone, 1400);
  }

  if (state === 'sent') {
    return (
      /* role="status" — the form this replaces is gone from the page, so
         without a live region a screen-reader user gets silence and no way to
         know the report was filed. */
      <p
        role="status"
        className="mt-2 rounded-[12px] bg-mint px-3 py-2 text-[13px] font-semibold text-foreground"
      >
        Thanks. We will take a look at this one.
      </p>
    );
  }

  return (
    <div className="mt-2 rounded-[12px] bg-card p-2.5 shadow-border">
      <label htmlFor={`report-note-${questionId}`} className="sr-only">
        What is wrong with this question?
      </label>
      <textarea
        id={`report-note-${questionId}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={1000}
        placeholder="What is wrong? (optional)"
        className="w-full resize-none rounded-[8px] bg-muted px-2.5 py-2 text-base text-foreground placeholder:text-warm-prose focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={state === 'sending'}
          className="inline-flex min-h-11 items-center rounded-full bg-brand px-4 text-[13px] font-bold text-brand-foreground transition-colors duration-150 hover:bg-brand-hover disabled:opacity-disabled focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {state === 'sending' ? 'Sending…' : 'Send report'}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-warm-secondary transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Cancel
        </button>
        {state === 'error' && (
          /* role="alert" — a failure that only appears visually leaves a
             screen-reader user believing the report was sent. */
          <span role="alert" className="text-[12px] font-semibold text-destructive">
            That did not send. Try again?
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * M8: the report chip's "Report" label used to be conditionally mounted
 * (`{reportFor === row.i && <span>Report</span>}`), so switching which
 * question's report is open -- or closing one -- removed the old label in
 * the same frame the new state applied, with no exit transition. Keeping the
 * label mounted for one more tick and fading its opacity down over 150ms
 * (CRAFT's motion budget for exits) means the old chip's label settles out
 * instead of just vanishing. Opacity only, per CRAFT §2 -- this never
 * touches layout/width, so it does not fight the chip's own icon-only
 * collapsed state.
 */
function FadeLabel({ show, children }: { show: boolean; children: import('react').ReactNode }) {
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) { setMounted(true); return; }
    const t = window.setTimeout(() => setMounted(false), 150);
    return () => window.clearTimeout(t);
  }, [show]);
  if (!mounted) return null;
  return (
    <span className={`transition-opacity duration-[150ms] motion-reduce:transition-none ${show ? 'opacity-100' : 'opacity-0'}`}>
      {children}
    </span>
  );
}

/** A question's diagram. If the picture cannot load, a plain note stands in, so it does not read as a broken part of the question. */
function FigureImage({ src, alt, dims }: { src: string; alt: string; dims?: [number, number] }) {
  const [bad, setBad] = useState(false);
  if (bad) {
    return (
      <p role="status" className="rounded-[6px] bg-muted px-3 py-2 font-sans text-[13px] text-warm-secondary">
        The diagram for this question did not load. Reload the page to try again.
      </p>
    );
  }
  /* With a recorded size the box is held from the first paint: the width is
     the one the 300px height cap gives, the height follows by ratio, and the
     padding (p-1.5, 12px in all) is taken off the room the picture may use. A
     picture with no recorded size sizes itself, as it always did. */
  const box = figureBox(dims);
  return (
    <img
      src={src}
      alt={alt}
      {...(dims ? { width: dims[0], height: dims[1] } : {})}
      loading="lazy"
      decoding="async"
      onError={() => setBad(true)}
      className={`${box ? '' : 'max-h-[300px] w-auto'} max-w-full rounded-[6px] bg-white p-1.5 shadow-border`}
      style={
        box
          ? { boxSizing: 'content-box', width: `min(${box.width}px, calc(100% - 12px))`, height: 'auto', aspectRatio: box.aspectRatio }
          : undefined
      }
    />
  );
}

/* One question card.
   A component of its own, held in memo: while the reader types in "Search in
   this paper" only the cards whose props changed are drawn again, not every
   question on a 186-question page. Everything it needs comes in as plain values
   or stable callbacks for that reason.
   The `blurPx` parameter is gone with the soft gate that needed it. It
   ramped a CSS blur across the gated tail; under the real gate those rows
   are never sent, so every card this renders is one the reader is entitled
   to and there is nothing left to soften. */
interface QuestionCardProps {
  row: BankQuestion;
  depth: number;
  /** The number the badge shows (resolveDisplayNumber). */
  shownNumber: string | null;
  /** The question's name for assistive tech. */
  label: string;
  paperId: string;
  reportOpen: boolean;
  dims: [number, number] | undefined;
  onToggleReport: (id: string) => void;
  onCloseReport: () => void;
}

const QuestionCard = memo(function QuestionCard({
  row, depth, shownNumber, label, paperId, reportOpen, dims, onToggleReport, onCloseReport,
}: QuestionCardProps) {
  /* QUEUE_20261002: a question held back on a live paper (set aside,
     rejected, or still being checked). The server sends no text, options
     or figure for it, so there is nothing to show but its number and a
     short note. No report chip: there is nothing to report yet. */
  if (row.held) {
    return <HeldQuestionCard key={row.i} id={row.i} number={shownNumber} depth={depth} />;
  }
  /* D66: the printed display_number, when the checker/admin has recorded
     one, wins over the client-derived a/b/c run lettering below -- it is a
     real fact about how the paper was numbered, not a guess from repeated
     raw numbers. Computed once so the body below can hide a leading
     repeat of the same number (owner: "the number lives in the number
     box only") without a second, possibly different, resolution. */
  const qLabel = label;
  /* The scanner's "[figure]" notes and leftover table bars are not the paper's
     words: not drawn here, kept in storage (src/lib/question-display.ts). */
  const show = { hasPicture: Boolean(row.f), number: row.n, shown: shownNumber, marks: row.m };
  const options = displayOptions(row.o, row.t, show);
  const reportName = reportOpen
    ? `Close report for question ${qLabel}`.trim()
    : `Report a problem with question ${qLabel}`.trim();
  return (
    /* D77: a sub-part ("5(a)") nests under its parent with an indent, one
       step per level (depth is 0 for every top-level question, so a paper
       with no parent_question_id at all keeps a flat list). The row is
       drawn as the printed paper draws it: number in the left margin, marks
       in brackets on the right (printed-paper.tsx). */
    <QuestionRow
      key={row.i}
      id={row.i}
      depth={depth}
      number={shownNumber}
      /* Many papers print their own "[3]" inside the words; then ours
         stands down so the number never shows twice. */
      marks={row.m !== null && !marksInText(row.m, row.t) ? row.m : null}
      aside={
        /* Report, a quiet flag under the marks rather than a full-width
           "Something wrong here?" button under every question. Icon only
           until it is needed; the label and the field appear on tap.

           The name carries the question's own number. A 186-question paper
           put 186 buttons in the accessibility tree reading the identical
           string, so a screen reader's element list was 186 indistinguishable
           rows and there was no way to tell which one you were on. `title`
           tracks aria-label rather than staying fixed, which had given the
           expanded chip two different names at once. */
        <button
          type="button"
          id={`report-chip-${row.i}`}
          onClick={() => onToggleReport(row.i)}
          aria-expanded={reportOpen}
          aria-label={reportName}
          title={reportName}
          /* min-h-11/min-w-11 keeps the real tap target at the 44px
             floor while the painted flag stays small, the same trick
             ui/chip.tsx uses. */
          className={`relative inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 font-sans text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
            reportOpen
              ? 'bg-brand-subtle text-brand-deep'
              : 'text-warm-label hover:bg-muted hover:text-foreground'
          }`}
        >
          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          <FadeLabel show={reportOpen}>Report</FadeLabel>
        </button>
      }
      /* After the stem and its options, not before them: the DOM order is
         the question, then the form you would use to describe a problem
         with it. */
      below={
        reportOpen ? (
          <QuestionReport
            questionId={row.i}
            paperId={paperId}
            onDone={() => {
              onCloseReport();
              /* Focus goes back to the flag that opened this. Without it the
                 whole form unmounts under the focused button and focus falls to
                 <body>, dropping a keyboard reader at the top of a 186-question
                 document. */
              window.requestAnimationFrame(() => {
                document.getElementById(`report-chip-${row.i}`)?.focus();
              });
            }}
          />
        ) : null
      }
    >
      {/* The small helper line: chapter, kind, suggested time and the paper's
          own label for this row's place in an OR-group ("Either", a repeated
          question number). The "OR" divider between rows is presentation;
          this label is the paper's own word. */}
      <QuestionMeta
        parts={[
          row.c,
          qtypeLabel(row.ty),
          showSuggestedTime(row.stm) ? `${row.stm} min` : null,
          row.al,
        ]}
      />
      <DebugId label="question" value={row.i} />

      {/* D66: question-level instructions ("Answer any three of the
          following"), printed above the question stem itself, as the source
          paper prints them. Distinct from the paper-level ones in the header
          above. */}
      {showQuestionInstructions(row.instr) && (
        <MathText
          text={row.instr as string}
          className="mb-1.5 text-[14px] italic leading-[1.55] text-warm-secondary"
        />
      )}

      <MathText
        text={displayBodyWithoutDuplicateNumber(displayQuestionText(row.t, show), shownNumber)}
        className="text-[15px] leading-[1.6] text-foreground"
      />

      {/* An MCQ without its choices is unanswerable, and 4,176 of them
          arrived with the History & Civics and Economics banks.

          Deliberately NOT re-lettered. 81% of these options already carry
          their own label from the paper ("a. Dominion status", "(c) 1947"),
          so adding a/b/c/d here would print "a. a. Dominion status"; the
          remaining 19% have no label in the source, and inventing one would
          be writing paper data the paper does not have. OptionList adds a
          dot only to an option with no label of its own: presentation, not
          a claim about how the paper numbered its choices. Text renders
          verbatim through MathText, same as the question stem. */}
      {options.length > 0 && <OptionList keyPrefix={row.i} options={options} />}

      {row.f && (
        <figure className="mt-2.5">
          {/* The recorded size lets FigureImage hold a correctly shaped box
              before the bytes arrive. Without it a figure-heavy paper shifts
              its text continuously as images load while the reader is
              scrolling through it.
              Generated by scripts/generate-figure-dimensions.ts, which reads
              the WebP headers directly rather than adding a native image
              dependency to a build whose logs we cannot read.
              Served from the paper-figures Storage bucket, not the deployed
              bundle -- see supabase/migrations/20260925130000_paper_figures_bucket.sql.
              getPublicUrl does no network call, just URL construction, so
              this costs nothing extra per card. */}
          <FigureImage
            src={supabase.storage.from('paper-figures').getPublicUrl(row.f).data.publicUrl}
            alt={`Figure for question ${shownNumber ?? ''}`}
            dims={dims}
          />
        </figure>
      )}
    </QuestionRow>
  );
});

/** The longest a paper's words wait for the list of picture sizes. */
const FIGURE_SIZES_WAIT_MS = 400;
/** The longest the sign-in box waits for the count of questions a reader can see. */
const COUNT_WAIT_MS = 2500;

/** Questions that can be drawn this instant: already here, and none with a picture whose size is still to come. */
function questionsNow(id: string | undefined, signedIn: boolean): BankQuestion[] | null {
  const rows = id ? peekPaperQuestions(id, signedIn) : undefined;
  return rows && !rows.some((r) => r.f) ? rows : null;
}

/** What is already known about a paper (lib/first-page.ts asks before the page is drawn). Until the session is known
 *  only the free questions count: everybody may see those. */
function paperNow(id: string | undefined): { row: BankPaperMeta | null; questions: BankQuestion[]; loading: boolean } {
  const row = (id ? peekPaper(id) : undefined) ?? null;
  const questions = row && !row.needsReview ? questionsNow(id, false) : null;
  return { row, questions: questions ?? [], loading: !(row?.needsReview || questions) };
}

export default function BankPaper() {
  const { id } = useParams<{ id: string }>();
  const [atStart] = useState(() => paperNow(id));
  const [row, setRow] = useState<BankPaperMeta | null>(atStart.row);
  /* How many of its questions a reader can see. `n` is null when that could not be read. Kept beside the row, not
     written into it, so a Retry that reads the row again does not put the higher raw count back. */
  const [seen, setSeen] = useState<{ id: string; n: number | null } | null>(null);
  const paper = useMemo(
    () => (row && seen?.id === row.id && seen.n !== null && seen.n !== row.questionCount ? { ...row, questionCount: seen.n } : row),
    [row, seen],
  );
  /* The maximum printed on the paper: undefined while it is being read, null when none was (lib/printed-max-marks.ts). */
  const [printedMax, setPrintedMax] = useState<{ id: string; n: number | null } | null>(null);
  const shownId = paper?.id;
  useEffect(() => {
    if (!shownId) return;
    let cancelled = false;
    readPrintedMax(shownId).then((n) => { if (!cancelled) setPrintedMax({ id: shownId, n }); });
    return () => { cancelled = true; };
  }, [shownId]);
  const printedNow = printedMax && printedMax.id === shownId ? printedMax.n : undefined;
  const marksShown = paper ? marksFact(printedNow, paper.marks) : null;
  const [questions, setQuestions] = useState<BankQuestion[]>(atStart.questions);
  const [loading, setLoading] = useState(atStart.loading);
  const [failed, setFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [chapter, setChapter] = useState('');
  const [q, setQ] = useState('');
  const [reportFor, setReportFor] = useState('');
  const [gateOpen, setGateOpen] = useState(false);
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  /* The list this paper was opened from (the cards pass it), so the back arrow
     returns there with its filters. A shared or searched link has none. */
  const cameFrom = readPaperBackFrom(location.state);

  /* P2-2: figure-dimensions.ts is a ~114KB generated source file (intrinsic
     width/height for every figure in the whole bank, not just this paper's),
     so it is its own chunk, fetched only for a paper that has a picture
     (R3P4). It is fetched when the questions arrive and, unless it is slow, before
     they are drawn, so every picture has its box from the first paint and the
     words below do not move when it loads. If the chunk cannot be had the
     pictures size themselves, as they did before. */
  const [figureDims, setFigureDims] = useState<Record<string, [number, number]> | null>(null);

  /* bank_papers.subject stores the raw bank spelling ("Mathematics"); every
     other site-facing surface (title, header, CTA, meta) uses the site's own
     vocabulary ("Maths") -- see src/lib/subject-vocabulary.ts. Every display
     site below reads this, never paper.subject directly. */
  const displaySubject = paper ? bankSubjectToSite(paper.subject) : '';
  /* The source a paper is shown under, or null when none is recorded. A null
     source is dropped from the title, the header and the card rather than
     printed as "School not recorded". */
  const sourceName = paper ? paperSourceName(paper.school) : null;
  /* The teachers for this paper's subject, class and board (X is class 10). */
  const teacherPath = paper ? paperTeacherPath(paper.subject, paper.cls, paper.board) : '';
  const paperHeading = paper
    ? [sourceName, `Class ${paper.cls} ${displaySubject}`].filter(Boolean).join(' · ')
    : '';

  /* This paper's own row, and then its own questions, and nothing else.
     It used to fetch the entire bank — 6,912 questions — to read one of them.

     The row loads at once: it does not depend on who is reading. A paper still
     under review shows no questions at all, not even the free preview, and the
     questions are asked for only after the row says the paper is open, so a
     coming-soon paper never calls the RPC and never writes read_events for
     content nobody is meant to see yet. */
  useEffect(() => {
    let cancelled = false;
    const now = paperNow(id);
    setRow(now.row);
    setQuestions(now.questions);
    setFigureDims(null);
    setFailed(false);
    setLoading(now.loading);
    if (!id) { setLoading(false); return; }
    loadPaper(id)
      .then((meta) => {
        if (cancelled) return;
        setRow(meta);
        if (!meta || meta.needsReview) setLoading(false);
      })
      .catch(() => { if (!cancelled) { setFailed(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [id, retryTick]);

  /* The questions, once the row has shown the paper is open AND the session is
     known. Asking earlier fetched the paper twice for a signed-in reader (the
     cache is keyed on signed in or not), showed them the sign-in lock for a
     moment, and recorded two opens.

     Re-runs when the user signs in, which is the whole point: the gate now
     withholds the rows themselves, so unlocking is a re-fetch, not a CSS
     change. `signedIn` rather than `user` so a new object identity for the
     same person does not re-request the paper.

     The visible count is a call of its own, below. */
  const paperId = paper?.id;
  const signedIn = Boolean(user);
  const paperOpen = Boolean(paper && !paper.needsReview);
  useEffect(() => {
    if (!id || authLoading || !paperOpen || paperId !== id) return;
    let cancelled = false;
    const now = questionsNow(id, signedIn);
    setQuestions(now ?? []);
    setLoading(!now);
    loadPaperQuestions(id, signedIn)
      .then(async (rows) => {
        if (cancelled) return;
        if (rows.some((row) => row.f)) {
          const sizes = import('@/content/figure-dimensions')
            .then((m) => m.FIGURE_DIMENSIONS as Record<string, [number, number]>)
            .catch(() => null);
          void sizes.then((dims) => { if (!cancelled && dims) setFigureDims(dims); });
          // The words never wait long for picture sizes: on a slow connection they are drawn first.
          await Promise.race([sizes, new Promise((done) => { setTimeout(done, FIGURE_SIZES_WAIT_MS); })]);
          if (cancelled) return;
        }
        setQuestions(rows);
        setLoading(false);
      })
      .catch(() => { if (!cancelled) { setFailed(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [id, signedIn, authLoading, paperOpen, paperId, retryTick]);

  /* The visible count, for every paper (one still under review holds questions back too). Until it is in, the row's own
     count is drawn; the sign-in box waits for it, because "38 more questions" that turns into 35 reads as a trick. It
     waits COUNT_WAIT_MS at the most, so a slow answer never hides the way to sign in. */
  useEffect(() => {
    if (!id || paperId !== id) return;
    let cancelled = false;
    const giveUp = setTimeout(() => { if (!cancelled) setSeen((cur) => (cur?.id === id ? cur : { id, n: null })); }, COUNT_WAIT_MS);
    loadPaperVisibleCount(id).then((n) => {
      clearTimeout(giveUp);
      if (!cancelled) setSeen((cur) => (n === null && cur?.id === id ? cur : { id, n }));
    });
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [id, paperId, retryTick]);

  useEffect(() => { setChapter(''); setQ(''); setReportFor(''); }, [id]);

  /* Same subject + class, for the "more papers like this" section — public
     metadata (school/cls/subject/board/year, no question text), so this
     runs for every visitor, not just a signed-in one. */
  const [siblings, setSiblings] = useState<{ id: string; title: string; year: string | number | null; questions: number | null }[]>([]);
  /* Keyed on the paper's own subject and class, not the paper object, so the
     count arriving a moment later does not ask again. */
  const siblingSubject = paper?.subject;
  const siblingClass = paper?.cls;
  useEffect(() => {
    if (!siblingSubject || !siblingClass) { setSiblings([]); return; }
    let cancelled = false;
    supabase
      .from('bank_papers')
      .select('id,school,cls,subject,year,question_count')
      .eq('is_published', true).gt('question_count', 0)
      .eq('needs_review', false)
      .eq('subject', siblingSubject)
      .eq('cls', siblingClass)
      // Undated papers last, as the index does (question-bank.ts pageQuery):
      // Postgres sorts NULLs first on DESC, which would lead the list with
      // papers that have no year.
      .order('year', { ascending: false, nullsFirst: false })
      .limit(50)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          /* A rail that is only a convenience, but a failed read must not look
             like "there are no more papers". One note, then the rail is simply
             absent as before. */
          if (error) reportLoadError('bank-paper-siblings', error, { what: 'more papers like this' });
          return;
        }
        setSiblings(data.map((r) => ({ id: r.id, title: [paperSourceName(r.school), `Class ${r.cls} ${bankSubjectToSite(r.subject)}`].filter(Boolean).join(' '), year: hasYear(r.year) ? r.year : null, questions: r.question_count })));
      });
    return () => { cancelled = true; };
  }, [siblingSubject, siblingClass]);

  const chapters = useMemo(() => {
    const seen: string[] = [];
    questions.forEach((row) => { if (row.c && !seen.includes(row.c)) seen.push(row.c); });
    return seen;
  }, [questions]);

  /* The box answers every keystroke at once; the list follows a beat behind, so
     typing never waits on drawing a long paper. */
  const deferredQ = useDeferredValue(q);
  const needle = deferredQ.trim().toLowerCase();
  const visible = useMemo(
    () => questions.filter((row) =>
      (!chapter || row.c === chapter) && questionMatchesSearch(row, needle)),
    [questions, chapter, needle],
  );

  /* D77: layout for the pipeline's structural fields -- a printed section
     heading ("Section A"), OR-alternatives ("Answer Q7 OR Q8") and sub-parts
     ("5" -> "5(a)", "5(b)"). Derived from `visible` (the already
     chapter/search-filtered list), not the raw `questions`, so a filter never
     shows a heading or an OR pair whose other half it just hid -- each of
     these three helpers is a pure, order-preserving pass and none of them
     re-sort, so they compose safely with that filter. Most papers have none
     of the three fields set; every one of these is empty for such a paper and
     the render below falls straight back to today's flat list. */
  const sectionHeadingsMap = useMemo(
    () => sectionHeadings(visible.map((row) => ({ i: row.i, sec: row.sec }))),
    [visible],
  );
  const altRuns = useMemo(
    () => alternativeRuns(visible.map((row) => ({ i: row.i, ag: row.ag }))),
    [visible],
  );
  const altFollowers = useMemo(() => alternativeFollowerIds(altRuns), [altRuns]);
  const childrenOf = useMemo(
    () => subPartsOf(visible.map((row) => ({ i: row.i, pid: row.pid }))),
    [visible],
  );
  const topIds = useMemo(
    () => new Set(topLevelIds(visible.map((row) => ({ i: row.i, pid: row.pid })))),
    [visible],
  );
  const byId = useMemo(() => new Map(visible.map((row) => [row.i, row])), [visible]);

  type RenderNode =
    | { kind: 'heading'; key: string; label: string }
    | { kind: 'or'; key: string }
    | { kind: 'card'; key: string; row: BankQuestion; depth: number };

  const renderNodes = useMemo(() => {
    const nodes: RenderNode[] = [];
    const pushWithChildren = (row: BankQuestion, depth: number) => {
      nodes.push({ kind: 'card', key: row.i, row, depth });
      for (const childId of childrenOf.get(row.i) ?? []) {
        const child = byId.get(childId);
        if (child) pushWithChildren(child, depth + 1);
      }
    };
    for (const row of visible) {
      if (!topIds.has(row.i) || altFollowers.has(row.i)) continue; // rendered elsewhere
      const heading = sectionHeadingsMap.get(row.i);
      if (heading) nodes.push({ kind: 'heading', key: `sec-${row.i}`, label: heading });

      const run = altRuns.get(row.i);
      if (run) {
        run.forEach((id, idx) => {
          if (idx > 0) nodes.push({ kind: 'or', key: `or-${row.i}-${idx}` });
          const member = byId.get(id);
          if (member) pushWithChildren(member, 0);
        });
      } else {
        pushWithChildren(row, 0);
      }
    }
    return nodes;
  }, [visible, topIds, altFollowers, sectionHeadingsMap, altRuns, childrenOf, byId]);

  /* The source splits a multi-part printed question ("1. a) ... b) ... c) ...")
     into one row per part, but every part carries the SAME printed number —
     the badge showed "1","1","1","2","2","2"... which reads as duplicated/
     wrong numbering, not as three parts of one question. This derives a
     display-only a/b/c suffix for runs that share a number; it never touches
     `row.n` itself or the question text, both of which stay exactly as
     stored. Built from the full, unfiltered `questions` (paper order), not
     `visible`, so the lettering stays stable regardless of chapter/search
     filtering. */
  const displayNumbers = useMemo(() => {
    const map = new Map<string, string>();
    let runNumber: string | null = null;
    let runIds: string[] = [];
    const flushRun = () => {
      if (runIds.length === 0) return;
      /* A run of rows that all carry NO printed number is not a multi-part
         question, it is a paper that never numbered its questions — every
         History and Economics paper in the bank is like this. Suffixing it
         produced "nulla", "nullb", "nullc" from the template literal below.
         The badge never showed it (it is gated on row.n), so this surfaced
         only once the report chip started naming the question. */
      if (runNumber === null || runNumber === '') return;
      if (runIds.length === 1) {
        map.set(runIds[0], runNumber);
      } else {
        runIds.forEach((id, idx) => map.set(id, `${runNumber}${String.fromCharCode(97 + idx)}`));
      }
    };
    for (const row of questions) {
      if (row.n !== runNumber) {
        flushRun();
        runNumber = row.n;
        runIds = [];
      }
      runIds.push(row.i);
    }
    flushRun();
    return map;
  }, [questions]);

  /* How a question is NAMED to assistive tech, which is a different job from
     the badge. The badge may legitimately show nothing when the paper printed
     no number; a control that acts on one question still has to say which one,
     or a 186-question paper puts 186 identically-named buttons in the
     accessibility tree. Falls back to paper position, counted over the full
     ordered list so it does not shift when a chapter filter is applied. */
  const questionNames = useMemo(() => {
    const map = new Map<string, string>();
    questions.forEach((row, i) => {
      map.set(row.i, displayNumbers.get(row.i) ?? `${i + 1}`);
    });
    return map;
  }, [questions, displayNumbers]);

  /* The sign-in gate — now a real one.

     It used to be a soft gate: every question was rendered and the tail merely
     blurred, so the rows were sitting in the DOM and in any unauthenticated API
     response. This now reads through the bank_paper_questions RPC with anon
     SELECT revoked, so a signed-out reader is SENT only the preview questions and the rest
     do not exist on the client. There is no blur to defeat and nothing to
     un-hide with devtools.

     `withheld` is therefore a difference between what the paper says it has and
     what the server was willing to send, not a slice index into rows we hold.
     It is only ever non-zero while signed out.

     The old "not applied while filtering" exemption is gone with the rows it
     protected: filtering cannot reveal a question the client never received. */
  /* Counted only once the session is known and the rows and the count have arrived: before
     that the reader is not "signed out", the questions are just not here yet,
     and a signed-in reader must never be shown the lock in that gap. */
  const withheld =
    paper && !user && !authLoading && !loading && seen?.id === paper.id
      ? Math.max(0, paper.questionCount - questions.filter((row) => !row.held).length)
      : 0;
  const filtering = Boolean(chapter || needle);

  /* Title and description come from src/lib/paper-seo.ts, the same builder
     scripts/prerender.ts uses, so the crawler's copy and the browser's copy of
     this page cannot disagree. */
  const paperSeo = paper ? buildPaperSeo(paper) : null;
  /* A paper id that does not resolve shows the site's own not-found page,
     with its title and description, rather than a paper-specific message.
     A failed read is a separate state (`failed`) and is not "not found". */
  const notFound = !loading && !failed && !paper;
  usePageMeta(
    notFound
      ? NOT_FOUND_TITLE
      : paperSeo ? paperSeo.title : 'Past paper | Shikshaq',
    notFound
      ? NOT_FOUND_DESCRIPTION
      : paper && paperSeo
        ? paper.needsReview
          ? `${paperSeo.heading.replace(/ question paper$/, '')} ${paper.exam}. This paper is being audited and is not open to read yet.`
          : paperSeo.description
        : 'Read a free past year question paper on Shikshaq.',
  );

  /* The description wording ("All N questions ... First two open to
     everyone, the rest free with an account") is the owner's choice of
     2026-09-30 and is true for a signed-out reader too. */

  /* One dot-separated line, not a wall of pills. As chips these five facts ran
     to two rows on a phone and pushed the first question below the fold. */
  const facts = paper
    ? [
        countNoun(paper.questionCount, 'question'),
        marksShown ? (printedNow ? `Maximum marks ${marksShown.value}` : `${marksShown.value} marks across all questions`) : null,
        chapters.length > 0 ? countNoun(chapters.length, 'chapter') : null,
        paper.exam,
        hasYear(paper.year) ? paper.year : null,
      ].filter(Boolean) as string[]
    : [];


  /* Stable, so a question card is not redrawn just because another one's
     report form opened. */
  const toggleReport = useCallback((qid: string) => setReportFor((cur) => (cur === qid ? '' : qid)), []);
  const closeReport = useCallback(() => setReportFor(''), []);

  const renderQuestion = (row: BankQuestion, depth = 0) => (
    <QuestionCard
      key={row.i}
      row={row}
      depth={depth}
      shownNumber={resolveDisplayNumber(row.dn, displayNumbers.get(row.i), row.n)}
      label={questionNames.get(row.i) ?? ''}
      paperId={paper?.id ?? ''}
      reportOpen={reportFor === row.i}
      dims={row.f ? figureDims?.[row.f] : undefined}
      onToggleReport={toggleReport}
      onCloseReport={closeReport}
    />
  );

  if (failed) {
    return (
      <div className="flex min-h-screen flex-col bg-panel">
        <main id="main-content" className={`flex-1 ${CONTAINER} py-10`}>
          <p role="alert" className="text-[15px] text-white/80">This paper did not load. Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => { setFailed(false); setLoading(true); setRetryTick((n) => n + 1); }}
            className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-[15px] font-bold text-brand-foreground"
          >
            Try again
          </button>
          <br />
          <Link to="/past-papers" className="mt-3 inline-flex min-h-11 items-center font-semibold text-indigo-link-on-dark">
            Back to past papers
          </Link>
        </main>
      </div>
    );
  }

  /* Not found is the site's own 404 page, so an old or removed paper link
     reads like any other dead URL. Loading and error are handled above and
     below and never reach this line. */
  if (notFound) return <NotFound />;

  return (
    <div className="flex min-h-screen flex-col bg-panel">
      {/* ONLY the title bar is sticky.
          All three controls used to be stuck together, which measured 166px at
          every width tested — 20% of a phone viewport, and 37% at 200% zoom,
          leaving 284px for the paper. DESIGN_SYSTEM.md §11: "Sticky headers
          must be short. Max h-14 on mobile; the content is the point."
          Identity and the way back stay put at ~68px; the search field and the
          chapter rail scroll away, which is fine because both are things you
          reach for deliberately rather than mid-read. */}
      <div className="sticky top-0 z-40 bg-panel shadow-[inset_0_-1px_0_rgba(255,255,255,.10)]">
        <div className={`${CONTAINER} flex items-center gap-3 py-[12px]`}>
          <Link
            to={cameFrom ?? '/past-papers'}
            aria-label={cameFrom ? 'Back' : 'Back to papers'}
            onClick={(e) => {
              /* A real Back, so the list comes back as it was left: the same
                 filters and the same place. Left alone for a new-tab click. */
              if (!cameFrom || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              navigate(-1);
            }}
            className="flex h-11 w-11 flex-none items-center justify-center rounded-full text-white transition-colors duration-tap hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
              <ArrowLeft size={17} strokeWidth={2.4} aria-hidden="true" />
            </span>
          </Link>

          {/* Both lines truncate, and at 320px the facts line loses most of
              itself ("17 chapters · Board Examination · 2018" cut to about a
              third). `title` gives the full value a way back. Most of it also
              reappears in the exam-header block below, which is why this is a
              tooltip rather than a layout change. */}
          <div className="min-w-0 flex-1">
            <h1
              className="flex items-center gap-1.5 truncate text-[14px] font-bold text-white"
              title={paper ? paperHeading : undefined}
            >
              <span className="truncate">
                {paper ? paperHeading : 'Past paper'}
              </span>
              {paper ? <DebugId label="paper" value={paper.id} /> : null}
            </h1>
            {(loading || facts.length > 0) && (
              /* Held open while loading: this bar grew by a line when the facts
                 arrived and pushed the whole paper down. */
              <p className="min-h-[18px] truncate text-[12px] tabular-nums text-white/60" title={facts.join(' · ') || undefined}>
                {facts.join(' · ')}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Outside the sticky block, so these scroll away with the page. */}
      {(loading || chapters.length > 1 || questions.length > 0) && (
        <div className="bg-panel">
          <div className={`${CONTAINER} pb-3`}>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-white/40"
                aria-hidden="true"
              />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search in this paper"
                aria-label="Search in this paper"
                className="h-10 w-full rounded-full bg-white/10 pl-10 pr-4 text-base text-white placeholder:text-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel"
              />
            </div>
            {/* Held for the chapter buttons, which nearly every Maths paper has and no other subject does yet. */}
            {loading && (!paper || displaySubject === 'Maths') && <div className="mt-2.5 h-9" aria-hidden="true" />}
            {chapters.length > 1 && (
              /* overscroll-x-contain: this row starts flush with the physical
                 left edge on mobile (-mx-4 cancels the page's own padding), so
                 a scroll gesture starting right at "All" collides with the
                 browser's own edge-swipe-back gesture without this. */
              <div className="-mx-4 mt-2.5 overflow-x-auto overscroll-x-contain px-4 scrollbar-hide sm:mx-0 sm:px-0">
                <div className="flex w-max items-center gap-2">
                  {['All', ...chapters].map((t) => {
                    const on = (t === 'All' && !chapter) || chapter === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setChapter(t === 'All' ? '' : t)}
                        className={`tap-44 flex h-9 flex-none items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel ${
                          on ? 'bg-brand-blue text-white' : 'bg-white/10 text-white/85 hover:bg-white/20'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <main id="main-content" className={`flex-1 ${CONTAINER} pb-14 pt-4`}>
        {/* The way to a teacher, near the top: until now it sat after the
            whole paper. The slot is held open while the paper loads and the
            link fills it, so nothing below moves when it appears. A paper
            that is not open yet gets it too: its reader still needs a teacher. */}
        {(loading || paper) && (
          <div className="mb-3 min-h-11">
            {paper && (
              <PaperTutorLink to={teacherPath} subject={displaySubject} />
            )}
          </div>
        )}
        {loading && !paper && <div className="h-[113px] sm:h-[59px]" aria-hidden="true" />}
        {paper && !paper.needsReview && (
          <>
            <PaperDisclaimerDialog />
            <PaperShareLock paperTitle={paperTitle(paper)} />
            <CaptureShield />
            <DisclaimerStrip tone="dark" school={sourceName} isBoard={paper.isBoardPaper} />
          </>
        )}

        {/* RD-004 document surface, now drawn as the printed sheet itself
            (printed-paper.tsx): a cream page lifted off the dark ground, as
            wide as a sheet of paper and centred. It runs the full length of
            the paper rather than scrolling inside itself, so the page keeps
            one scrollbar. */}
        <PaperSurface>
          {/* The final layout in outline, one part at a time: the header's outline
              goes when the header arrives, the rows' when the questions do. They
              used to be one block above the header, so for a moment the paper's
              own title was drawn under the grey rows and then thrown to the top. */}
          {loading && <p role="status" className="sr-only">Loading the paper</p>}
          {loading && !paper && (
            <div className="mx-auto h-[118px] w-full max-w-md animate-shimmer rounded-[6px] bg-muted bg-[length:200%_100%]" aria-hidden="true" />
          )}

          {/* Coming soon: the paper is listed (is_published stays true — it
              was findable from a card, a search result or a direct link) but
              not open yet. No exam header, no question list, no withheld-
              questions lock -- there is genuinely nothing behind this but the
              audit note, matching "you can't actually open it" rather than
              a locked preview of content that isn't ready to show. */}
          {paper && paper.needsReview && (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
                <Clock size={22} strokeWidth={2} className="text-warm-label" aria-hidden="true" />
              </span>
              <h2 className="font-display text-[21px] font-extrabold tracking-[-0.03em] text-foreground">
                Coming soon
              </h2>
              <p className="max-w-[42ch] text-[14px] leading-[1.6] text-warm-prose">
                This paper is being audited to make sure the content is
                correct before it goes live. Check back soon.
              </p>
              <Link
                to="/past-papers"
                className="mt-1 inline-flex min-h-11 items-center rounded-full bg-brand-blue px-5 text-[14px] font-bold text-white transition-transform duration-tap hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                Browse other papers
              </Link>
            </div>
          )}

          {/* The top of the printed paper: school, exam and year, class and
              subject, then time allowed and the marks, then the general
              instructions. Each is drawn only when the paper recorded it
              (D66), so a fact is never invented to fill a line. */}
          {paper && !paper.needsReview && (
            <PaperHeader
              source={sourceName}
              {...paperHeaderLines({
                exam: paper.exam,
                year: hasYear(paper.year) ? paper.year : null,
                cls: paper.cls,
                subject: displaySubject,
                board: paper.board,
              })}
              time={formatPaperTime(paper.allowedTimeMinutes)}
              marks={marksShown}
              marksLoading={printedNow === undefined}
              generalInstructions={paper.generalInstructions}
              incompleteNote={paper.incompleteNote}
            />
          )}

          {loading && !paper?.needsReview && (
            /* Ten rows, so the footer waits below the screen on a tablet too. */
            <div className="mt-5 grid gap-5" aria-busy="true">
              {Array.from({ length: 10 }, (_, i) => (
                <div key={i} className="h-[72px] animate-shimmer rounded-[6px] bg-muted bg-[length:200%_100%]" />
              ))}
            </div>
          )}

          {paper && !paper.needsReview && visible.length > 0 && (
            /* data-paper-locked drives the print rule in index.css: Ctrl+P and
               "Save as PDF" render the page without the questions, so printing
               is not a way around the gate. Selection is off here and nowhere
               else on the page -- see paperLockClass. */
            <ol data-paper-locked data-protected aria-label="Questions" className={`mt-2 grid grid-cols-1 gap-1 stagger-children ${paperLockClass}`}>
              {renderNodes.map((node) => {
                if (node.kind === 'heading') {
                  /* D77: a printed section heading ("Section A"), shown once
                     above the first question of a run that carries it -- never
                     repeated per row, never shown for a paper with no
                     section_label at all. */
                  return <SectionTitle key={node.key} label={node.label} />;
                }
                if (node.kind === 'or') {
                  /* D77: the divider between OR-alternatives -- presentation
                     only, so it is hidden from assistive tech; the alt-group
                     label on each question (above) carries the actual words. */
                  return <OrDivider key={node.key} />;
                }
                return renderQuestion(node.row, node.depth);
              })}
            </ol>
          )}

          {/* The lock.

              There is no blurred tail any more because there is no tail: the
              server sent only the preview questions and kept the rest. So this states the
              count from the paper's own question_count rather than pretending
              to show rows it does not have -- honest about what is behind it,
              and impossible to defeat by deleting a CSS filter.

              Hidden while filtering: "182 more questions" under a chapter
              search reads as a claim about the search, not about the paper. */}
          {paper && !paper.needsReview && withheld > 0 && !filtering && (
            <div className="mt-4 rounded-[12px] border-t-2 border-dashed border-border bg-brand-blue-subtle px-4 py-5 text-center font-sans">
              <p className="text-[17px] font-extrabold tracking-[-0.03em] text-foreground">
                {withheld} more {withheld === 1 ? 'question' : 'questions'} in this paper
              </p>
              <p className="mx-auto mt-1 max-w-[34ch] text-[14px] leading-[1.5] text-warm-prose">
                Reading the rest is free. It just needs an account, so we can
                keep your place across papers.
              </p>
              <button
                type="button"
                onClick={() => setGateOpen(true)}
                className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-blue px-5 text-[14px] font-bold text-white transition-transform duration-tap hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                Sign in to read all {paper?.questionCount ?? questions.length}
              </button>
            </div>
          )}


          {paper && !paper.needsReview && visible.length === 0 && !loading && (
            /* A signed-out reader is searching the preview questions, not the paper,
               so "nothing matches" would be a false negative on a paper that
               does contain the word. Say which haystack was actually searched. */
            <p className="font-sans text-[15px] text-warm-prose">
              {withheld > 0
                ? `No match in the ${searchableCount(questions)} free questions. The other ${withheld} are behind a free account.`
                : 'Nothing in this paper matches that.'}
            </p>
          )}
        </PaperSurface>

        {paper && !paper.needsReview && (
          <div className="mt-4 rounded-[24px] bg-brand p-[18px]">
            <p className="text-[17px] font-extrabold tracking-[-0.03em] text-brand-foreground">
              Stuck on one of these?
            </p>
            {/* Was hardcoded to Maths in both the label and the href, which
                sent a reader of a History & Civics paper to maths teachers.
                The route is resolved from SUBJECT_PATH_TO_FILTER (the same
                table the subject pages themselves are built from) so the
                link can only ever point at a route that exists; anything
                without its own page falls back to the filtered browse. */}
            <Link
              to={teacherPath}
              onClick={() => recordPaperTutorLinkClicked(displaySubject, 'bottom')}
              className="mt-3 inline-flex h-[46px] items-center rounded-full bg-panel px-5 text-[14px] font-bold text-background transition-transform duration-tap hover:-translate-y-0.5 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Find {displaySubject} teachers
            </Link>
          </div>
        )}

        {paper && <MorePapers items={siblings} currentId={paper.id} />}
      </main>

      {/* The canonical papers sign-in sheet, already built for exactly this
          and unused until now. Named the specific paper rather than prompting
          generically, per its own rule 4. */}
      <GateSheet
        open={gateOpen}
        onOpenChange={setGateOpen}
        flavor="papers"
        redirectTo={`/past-papers/${id ?? ''}`}
        paperTitle={paper ? [sourceName, `Class ${paper.cls} ${displaySubject}`].filter(Boolean).join(' ') : null}
        paperSubject={displaySubject || "Maths"}
        tutorHref={paper ? teacherPath : null}
      />

      <Footer seamFill="panel" />
    </div>
  );
}
