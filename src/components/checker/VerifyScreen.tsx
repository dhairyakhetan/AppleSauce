import { useOnline } from '@/hooks/useOnline';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MathText } from '@/components/papers/math-text';
import { OptionsEditor } from '@/components/checker/OptionsEditor';
import { PartCard } from '@/components/checker/PartCard';
import { FIX_RULE_LINE, RulesInfo, ShortcutsPopover } from '@/components/checker/CheckerPopovers';
import { PaperPageFlip } from '@/components/checker/PaperPageFlip';
import { QuestionDiagrams } from '@/components/checker/QuestionDiagrams';
import { diagramItems, diagramPaths, diagramsKey, withoutShownFigureFlag } from '@/lib/checker-diagrams';
import { flipStartPage, PAGE_NOT_FOUND_TITLE, type PaperPage } from '@/lib/paper-pages';
import { rotationOfPage, type PageRotation } from '@/lib/page-rotation';
import { AiSurePill, PanelTabs, PrintedFrame, TypedFrame, VERIFY_TABS, type PanelId } from '@/components/checker/Panels';
import { tileForNextQuestion } from '@/lib/checker-bento';
import { BentoTile, FadeScroll, ImageLightbox, TilePager, useBentoWide } from '@/components/checker/BentoParts';
import { ChangesChip, ChangesPanel, MarksInsideHint, QuestionChips, ToolsToolbar } from '@/components/checker/TypedBits';
import { toolBlockedByUnsavedEdit, toolById, type CheckerToolId } from '@/lib/checker-tools';
import { CheckerSkeleton, Callout, CheckGuidance, CheckTipLine, ContextPart, Modal, SplitPreview, useSignedUrl, useSignedUrls } from '@/components/checker/CheckerBits';
import { PartPictures } from '@/components/checker/PartPictures';
import { ArrowLeft, Check, CircleHelp, Maximize2, Pencil, SkipForward, Undo2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CheckerApi, CheckerQuestion, CheckerStats } from '@/lib/checker-api';
import { whatToCheck } from '@/lib/checker-kid-reasons';
import { englishContext, passageHeading } from '@/lib/checker-english';
import { assembleQuestionContext, wholeQuestionRows, type QuestionContext } from '@/lib/checker-context';
import { focusedPartId, noPictureSummary, planCheckerPicture, planPartPictures, pictureHeading, PICTURE_MAY_MISS_PARTS, type PartPicture, type PicturePlan } from '@/lib/checker-pictures';
import { pageNotFound, planVerifiedPage, PAGE_HEADING, type PagePlan } from '@/lib/checker-page';
import { describeLanes, unmappedCodes } from '@/lib/checker-lanes';
import { lostTextSuggestion, LOST_TEXT_CONFIRM, LOST_TEXT_HEADING, LOST_TEXT_NOTE, LOST_TEXT_TITLE } from '@/lib/checker-lost-text';
import {
  typoSaveProblem,
  TYPO_CHECKBOX_LABEL,
  TYPO_RULE_TITLE,
  TYPO_NOTE_LABEL,
  TYPO_NOTE_MAX,
} from '@/lib/checker-save';
import { DebugFacts } from '@/components/admin/DebugFacts';
import { PageImageViewer } from '@/components/checker/PageImageViewer';
import { matchCheckerKeyboardEvent } from '@/lib/checker-shortcuts';
import {
  isBlankBody,
  isOrOnlyBody,
  OR_ONLY_BUTTON,
  OR_ONLY_DONE,
  OR_ONLY_NOTE,
  OR_ONLY_TITLE,
  looksGarbled,
  codePointOffset,
  splitHalves,
  canSplitAt,
  bigEdit,
  moveMarksOut,
  BIG_EDIT_WARNING,
} from '@/lib/checker-body';
import { checkerErrorAdvice, nextLoadProblem, reopenErrorMessage, type NextLoadProblem, undoErrorMessage, UNDONE_FIX_NOTE, UNDONE_NOTE, LOAD_FAILED_TITLE, LOAD_FAILED_NOTE, PAPER_GONE_TITLE, PAPER_GONE_NOTE } from '@/lib/checker-errors';
import { type EditableOption } from '@/lib/option-editing';
import {
  clearDraft,
  draftOwnerKey,
  draftScope,
  draftsFromQuestion,
  ESC_AGAIN_NOTICE,
  ESC_CONFIRM_MS,
  escapeStep,
  isEdited,
  loadDraft,
  planAnswer,
  pruneDrafts,
  sameDrafts,
  saveDraft,
} from '@/lib/checker-drafts';
import { countsAsNewAnswer, statsWithOneMore, STATS_READ_MS } from '@/lib/checker-counters';
import { createCallThrottle } from '@/lib/call-throttle';
import { shouldAskForQuestionsAgain } from '@/lib/checker-live-refresh';
import { aiSureQueryKey, diagramsQueryKey, SEED_STALE_MS, seedNextQuestion } from '@/lib/checker-next-seed';
import { PAPERS_STALE_MS, papersReader } from '@/lib/checker-papers-read';
import { usePaperReviewChannel, useLiveRefresh } from '@/hooks/usePaperReviewChannel';
import { isForeignChangeToOpenQuestion } from '@/lib/paper-review-realtime';
import {
  answeredElsewhere,
  ANSWERED_ELSEWHERE_NOTE,
  canUndoNow,
  forgetAnswered,
  KEPT_WORDS_NOTE,
  KEPT_WORDS_TITLE,
  lastStepCannotBeUndone,
  mayBeMyOtherTabAnswering,
  recordAnswered,
  SKIPPED_SOME_NOTE,
  skippedLeftState,
  typedWordsOfVerdict,
  typedWordsOnScreen,
  undoTitle,
  type AnsweredEntry,
} from '@/lib/checker-aftermath';
import { DebugId } from '@/components/DebugId';
import { ActionButton } from '@/components/checker/CheckerButtons';
import { ACTION_ICON_CLASS } from '@/lib/checker-button-styles';
import { CheckerWalkthrough } from '@/components/checker/CheckerWalkthrough';
import { CHECKER_PRACTICE_PATH, CHECKER_TOUR_PARAM, hasSeenWalkthrough, markWalkthroughSeen } from '@/lib/checker-onboarding';
import { paperLabel } from '@/lib/checker-progress';
import { heldBackNote, loadGate, papersAfterVerdict, paperProgressOf, skippedNote, type MyPaper } from '@/lib/verifier-papers';
import { IncomingCard, PaperStrip, SaveStatusChip } from '@/components/checker/AdvanceBits';
import { useCheckerOutbox } from '@/components/checker/useCheckerOutbox';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { cardEnterClass, cardId, isPaperChange, paperStripInfo } from '@/lib/checker-card-motion';
import { clearPrefetch, dropWarm, prefetchNext, warmAhead, WARM_ENOUGH, type WarmQuestion } from '@/lib/checker-prefetch';
import { offlinePrefetchDeps } from '@/lib/checker-prefetch-fallback';
import { clearPictureCache, primePicture, withPictureCache } from '@/lib/checker-picture-cache';
import { ASK_HELP_NO_REASON, type OutboxEntry, type VerdictKind, type VerdictPayload } from '@/lib/checker-outbox';
import { decideAck, isConfirmedNotSaved } from '@/lib/checker-advance';
import type { VerdictAndNext } from '@/lib/checker-verdict-next';
import '@/components/checker/checker-motion.css';

/* The verify screen ("Start checking"): one question of one paper at a time.
   The question and its details are on the left; the picture of the printed
   page is on the right and switches with the question. Pass, Fix it, Ask the
   HOD and Skip load the next question of the same paper. When nothing is left
   it says the paper is finished and goes back to the list.

   Moved out of pages/Checker.tsx: the logic, the picture rules (a doubtful crop
   is never shown, an unverified page is never shown, no picture at all falls
   back to the whole paper) and the keyboard shortcuts are unchanged. */

type Mode = 'check' | 'fix' | 'split';

const HELP_REASONS = [
  'I cannot read the words',
  'The words are scrambled',
  'There is no question here',
  'The picture is of a different question',
];

/** The server refuses a "send back to the AI" with fewer characters than this (checker_ask_for_ai_redo). */
const MIN_AI_REDO_REASON = 5;
/** ... and with more than this (checker_ask_for_ai_redo refuses over 500 characters, for good). */
const HELP_REASON_MAX = 500;

/** A phone or tablet (a finger, not a mouse): there the keyboard covers half the screen as soon as a box has focus. */
function coarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

export function VerifyScreen({
  api,
  scope,
  dummy,
  paperId,
  userId,
  userName,
  onExit,
  onList,
  toolbar,
  reopenQuestionId,
  onReopenTaken,
  suspended = false,
}: {
  api: CheckerApi;
  scope: string;
  dummy: boolean;
  paperId: string;
  userId?: string;
  userName?: string | null;
  /** Back to the paper's list of questions. */
  onExit: () => void;
  /** Back to the list of all my papers (the finished screen's button says so). */
  onList?: () => void;
  /** The page's own small controls (counts, Menu ...), shown in the top tile so the page needs no header row of its own. */
  toolbar?: ReactNode;
  /** A question the verifier already marked Done and chose to Edit from the paper's list. It is reopened (verifier_reopen_question)
   *  and shown first, instead of the next question in line. Used once, on the first load. */
  reopenQuestionId?: string;
  /** Called once the reopen has been taken, so the page can drop it from the URL (a refresh must not reopen it again). */
  onReopenTaken?: () => void;
  /** True while a dialog from the page (the Menu) is open: the keys do nothing to the question behind it. */
  suspended?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const labelRef = useRef('this paper');
  // Both counters on My papers (questions and papers) move after an answer (audit CK-10, 27 Nov 2026: the Papers chip never did).
  // My own answers are counted here by arithmetic (see checker-counters.ts), so the number is not read from the server after
  // every answer: the real number is read at most every STATS_READ_MS while working, and at once when a paper ends and on Undo.
  // The papers count is only marked out of date after an answer and read when My papers comes back (see Checker.tsx).
  const statsKey = ['checker-my-stats', scope] as const;
  const paperStatsKey = ['checker-my-paper-stats', scope] as const;
  const statsRead = useMemo(
    () => createCallThrottle(() => void qc.invalidateQueries({ queryKey: ['checker-my-stats', scope] }), STATS_READ_MS, { leading: false }),
    [qc, scope],
  );
  useEffect(() => () => statsRead.cancel(), [statsRead]);
  // Questions counted in this visit, so answering one again (Undo, Edit) does not add it twice.
  const countedRef = useRef<Set<string>>(new Set());
  /** Read the real numbers now (a paper ran out, Undo). `papersNow`: the papers count too, not only marked out of date. */
  const invalidateStats = (papersNow = false) => {
    statsRead.cancel();
    qc.invalidateQueries({ queryKey: statsKey });
    qc.invalidateQueries({ queryKey: paperStatsKey, ...(papersNow ? {} : { refetchType: 'none' as const }) });
  };
  /** The server took one of my verdicts: move the counter on screen, and check it against the server a little later. */
  const countOwnAnswer = (entry: OutboxEntry) => {
    if (countsAsNewAnswer(entry.kind, entry.questionId, countedRef.current)) {
      countedRef.current.add(entry.questionId);
      qc.setQueryData<CheckerStats | undefined>(statsKey, (prev) => statsWithOneMore(prev));
    }
    qc.invalidateQueries({ queryKey: paperStatsKey, refetchType: 'none' });
    statsRead.call();
  };

  /* Speed (checker speed plan, 12 Oct 2026): the next question appears the
     moment a verdict is pressed, not after the save comes back, and its WORDS
     arrive with the save's own answer.

       1. The verdict is written to the outbox (src/lib/checker-outbox.ts,
          localStorage) and sent in the background, in order, with retries.
          It is never lost and never sent twice.
       2. ONE call does both jobs: verifier_verdict_and_next saves the verdict
          and returns the next question of the paper, already leased to this
          checker, with its context (checker-verdict-next.ts). There is no
          separate "next question" fetch after a verdict. The answer reaches
          `ackedVerdict`, which asks decideAck (checker-advance.ts) what to do:
          show it, show "paper finished", or ignore it when the person has
          moved on. A refused verdict serves nothing: the question comes back
          with the reason.
       3. The pictures of the questions after this one are signed and decoded
          ahead through verifier_peek_next_in_paper, which leases nothing
          (checker-prefetch.ts), and the picture of a question that has just
          arrived starts signing before it is shown (checker-picture-cache.ts).
       4. Until the answer is back, the card is the next question's frame with
          its picture and placeholders; the answered question is hidden at
          once (`maskedIds`), so a second press can only land on a card that
          is ready.

     The words of a question are only ever the ones the server returned:
     nothing is guessed or carried over. */
  // Skipped questions wait for later: they are served only after the
  // verifier asks to go through them (20261008160000).
  const [includeSkipped, setIncludeSkipped] = useState(false);
  const includeSkippedRef = useRef(false);
  includeSkippedRef.current = includeSkipped;
  const nextKey = ['verifier-next', scope, paperId, includeSkipped] as const;
  const keyFor = (inc: boolean) => ['verifier-next', scope, paperId, inc] as const;
  const picApi = useMemo(() => withPictureCache(api), [api]);
  // The paper's page list is read once and kept (the same cache the page's own picture uses), so the whole-paper flip does
  // not reload it for every question (audit CK-18).
  const pagesCacheKey = (pid: string) => ['checker-paper-pages', scope, pid] as const;
  const loadPagesCached = (pid: string) =>
    qc.fetchQuery({ queryKey: pagesCacheKey(pid), queryFn: () => api.paperPages(pid), staleTime: 5 * 60 * 1000 });
  const reducedMotion = usePrefersReducedMotion();
  // Tablet and up: every tile on one screen. Below 768: swipeable tiles (Question | Page | Fix).
  const wide = useBentoWide();
  // A picture opened full screen.
  const [lightbox, setLightbox] = useState<{ src: string; alt: string; rotation?: PageRotation } | null>(null);

  /** Questions the checker has answered whose card must not come back: the
   *  fetch that follows an answer may still hold the old row for a moment. */
  const [maskedIds, setMaskedIds] = useState<ReadonlySet<string>>(() => new Set());
  const maskedRef = useRef<ReadonlySet<string>>(maskedIds);
  const mask = (id: string) => {
    const next = new Set(maskedRef.current).add(id);
    maskedRef.current = next;
    setMaskedIds(next);
  };
  const unmask = (id: string) => {
    if (!maskedRef.current.has(id)) return;
    const next = new Set(maskedRef.current);
    next.delete(id);
    maskedRef.current = next;
    setMaskedIds(next);
  };
  // True from a verdict until the next question (or the end of the paper) is on screen.
  const [advancing, setAdvancing] = useState(false);
  const [nextFailed, setNextFailed] = useState(false);
  // Why the last plain read of the next question failed (only read while nextFailed is set).
  const [failedKind, setFailedKind] = useState<Exclude<NextLoadProblem, 'none'>>('failed');
  // The next question's picture, when it was warmed ahead, shown on its card while the words arrive.
  const [incoming, setIncoming] = useState<{ id: string; pictureUrl: string | null } | null>(null);
  const warmedRef = useRef<WarmQuestion[]>([]);
  const fetchSeq = useRef(0);
  const appliedSeq = useRef(0);
  const questionRef = useRef<CheckerQuestion | null>(null);

  const { box, state: outboxState } = useCheckerOutbox(api, scope, userId, {
    onAck: (entry, result) => ackedVerdict(entry, result),
    onReject: (entry, err) => rejectedVerdict(entry, err),
  });
  const pendingIds = useMemo(() => new Set(outboxState.entries.map((e) => e.questionId)), [outboxState]);
  // Verdicts of THIS paper still on their way (another paper's do not hold this screen).
  const pendingHere = outboxState.entries.filter((e) => e.paperId === paperId).length;

  // "Edit" on a Done question: the first load reopens it instead of asking for the next one. Taken once, so a
  // refresh or a later fetch goes back to the normal order (the reopened question is leased to me and comes first anyway).
  const reopenOnce = useRef<string | null>(reopenQuestionId ?? null);
  async function fetchFirstRow(inc: boolean): Promise<CheckerQuestion | null> {
    const id = reopenOnce.current;
    reopenOnce.current = null;
    if (id) {
      onReopenTaken?.();
      try {
        const row = await api.reopenQuestion(id);
        primePicture(api, row);
        // It is no longer Done: the paper's progress and its list must say so.
        qc.invalidateQueries({ queryKey: ['verifier-papers', scope] });
        qc.invalidateQueries({ queryKey: ['verifier-paper-questions', scope, paperId] });
        // Not a short notice any more: a banner stays up while the reopened question is on screen (audit CK-12 / CK-23).
        setReopenedId(row.id);
        return row;
      } catch (err) {
        setNotice({ text: reopenErrorMessage(err), tone: 'warn' });
      }
    }
    return fetchNextRow(inc);
  }

  const questionQuery = useQuery({
    queryKey: nextKey,
    queryFn: () => fetchFirstRow(includeSkipped),
    retry: 1,
    // Always ask the server: the question is leased for 10 minutes, so a cached
    // one may have been taken by the time it is shown.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    // "Go through skipped ones" changes the key: keep the card that is up
    // (hidden or not) instead of flashing a skeleton. A paper that was
    // finished (null) has nothing to keep, so it loads as before.
    placeholderData: (prev) => prev ?? undefined,
  });
  // A failed read of the next question, told apart: a paper that closed behind us is not a sign-in problem.
  // A refused verdict reads the next question the plain way (loadNext): its failure is told apart the same way.
  const nextProblem =
    nextFailed && failedKind !== 'failed' ? failedKind : nextLoadProblem(questionQuery.error, questionQuery.data);
  const nextIsError = nextProblem !== 'none';
  const rawQuestion = questionQuery.data ?? null;
  // The card that was just answered stays hidden until its replacement is here.
  const maskedRaw = rawQuestion != null && (maskedIds.has(rawQuestion.id) || pendingIds.has(rawQuestion.id));
  const question = rawQuestion && !maskedRaw ? rawQuestion : null;
  // loadGate, not isLoading: on weak signal the read is paused (isLoading false, no data), and that must show the
  // skeleton, never a false "Paper finished" (CLAUDE.md, Testing).
  const questionGate = loadGate(questionQuery);
  const showIncoming = !question && questionGate !== 'loading' && (maskedRaw || advancing || pendingHere > 0);

  // Where the verifier is in this paper: "3 of 12 done". The paper's row
  // is shared with the list, and the old answer stays on screen while the new
  // one loads so the bar does not flicker between questions.
  // Read again after 30 seconds, or at once when something marked it out of date (an answer, Undo, an HOD action).
  const papersQuery = useQuery({
    queryKey: ['verifier-papers', scope],
    queryFn: papersReader(api, qc, scope),
    staleTime: PAPERS_STALE_MS,
    placeholderData: keepPreviousData,
  });
  const paperRow = papersQuery.data?.find((p) => p.paper_id === paperId) ?? null;
  const paperGate = loadGate(papersQuery);
  const progress = paperRow ? paperProgressOf(paperRow) : null;
  // Skipped questions stay on the paper for later. When nothing but skipped
  // ones are left, the screen says so instead of looping them back.
  const skippedCount = paperRow?.skipped ?? 0;
  if (question) labelRef.current = paperLabel(paperRow ?? question);
  const currentPaperLabel = question ? paperLabel(paperRow ?? question) : labelRef.current;

  // How sure the computer was, as a whole percent, for the question on screen (null for most questions: no pill then).
  // A hint only: it loads after the card, is cached per question, and a failure is just "no pill".
  const sureQuery = useQuery({
    queryKey: aiSureQueryKey(scope, question?.id),
    queryFn: () => api.questionAiSure(question!.id),
    enabled: Boolean(question),
    // The answer that brought the question may already have put the number here (seedNextQuestion): then nothing is asked.
    staleTime: SEED_STALE_MS,
    refetchOnMount: false,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const sureChip = question && sureQuery.data != null ? <AiSurePill percent={sureQuery.data} /> : null;

  // The stored diagram(s) of this question, and of the shared stem above it, shown beside the picture with
  // no tap (owner, 6 Nov 2026: "when it has an accompanying diagram, it should also show to the checker").
  // Fail-soft: until verifier_question_diagrams is applied (20261106200000) the list is empty and nothing
  // extra is drawn. A diagram whose link is still loading is simply not drawn yet; it never holds the question.
  const diagramsQuery = useQuery({
    queryKey: diagramsQueryKey(scope, question?.id),
    queryFn: () => api.questionDiagrams(question!.id),
    enabled: Boolean(question),
    // Seeded the same way as the number above when the answer carried the diagrams.
    staleTime: SEED_STALE_MS,
    refetchOnMount: false,
    // A read that failed is tried again, and says so when it still fails (audit CK-19, 27 Nov 2026); before, every
    // failure was an empty list kept for ten minutes, so a missing diagram looked like "no diagram".
    retry: 2,
    retryDelay: 1500,
    refetchOnWindowFocus: false,
  });
  const diagramList = question ? diagramsQuery.data ?? [] : [];
  const diagramUrls = useSignedUrls(picApi, diagramsKey(question?.id, diagramList), diagramPaths(diagramList));
  const diagramShown = diagramItems(diagramList, diagramUrls);

  // Lost text: no words, but the AI transcribed the page (checker-lost-text.ts).
  const lost = question ? lostTextSuggestion(question.body, question.flag_detail) : null;

  // W11: the whole question a sub-part belongs to (empty for a standalone
  // question, and also empty if the RPC is not deployed yet).
  const contextQuery = useQuery({
    queryKey: ['checker-question-context', scope, question?.id],
    queryFn: () => api.questionContext(question!.id),
    enabled: Boolean(question?.id),
    staleTime: 5 * 60 * 1000,
  });
  const context: QuestionContext | null = question ? assembleQuestionContext(contextQuery.data, question.id) : null;

  // The one picture of the printed paper (checker-pictures.ts). Null plan =
  // no trustworthy crop, so no signed URL is asked for. Owner, 2026-09-28:
  // never a tap-to-show button, never a doubtful crop.
  // A question with parts shows one picture per part, mirroring the typed words
  // (planPartPictures); with no crop of its own on any part it is the single picture below.
  const partRows = wholeQuestionRows(context);
  const partPictures: PartPicture[] | null = question && !contextQuery.isLoading ? planPartPictures(partRows) : null;
  const checkedPartPath = partPictures?.find((p) => p.current)?.path ?? '';
  const picturePlan: PicturePlan | null = !question || contextQuery.isLoading
    ? null
    : partPictures
      ? checkedPartPath
        ? { path: checkedPartPath, kind: 'own', doubtful: false, mayMissParts: false }
        : null
      : planCheckerPicture(question, context);
  // The view aid: which part the highlight pair (typed words left, picture right) is on. It
  // starts on the part being checked and only ever moves the view: the checked question, the
  // lease and the saved verdict are decided by `question`, never by this.
  const [focusPick, setFocusPick] = useState<{ questionId: string; partId: string } | null>(null);
  const focusId = question
    ? focusedPartId(focusPick, question.id, partRows.map((r) => r.id))
    : '';
  const focusPart = (partId: string) => {
    if (question) setFocusPick({ questionId: question.id, partId });
  };
  // The verified whole page, beside every question that has one, crop or not
  // (owner round 24, checker-page.ts). Null when the page is not verified.
  const pagePlan: PagePlan | null = question && !contextQuery.isLoading ? planVerifiedPage(question) : null;
  const viewPath = picturePlan?.path ?? '';
  const pagePath = pagePlan?.path ?? '';
  // Crop first; the whole page only after a tap (owner 2026-10-03). With no
  // crop the page is the only picture, so it is shown straight away. The page
  // image is not even requested until it is wanted.
  const [showPage, setShowPage] = useState(false);
  // The whole paper as a page-flip, behind a tap, for a question that has a crop but no verified
  // page of its own (bug tracker, 2 Nov 2026: "most papers cropped, cannot view the whole paper").
  const [showPaper, setShowPaper] = useState(false);
  const picturePlanKey = question && !contextQuery.isLoading ? `${question.id}|${viewPath}` : '';
  // undefined = still looking, null = none (or it failed to load).
  const pictureUrl = useSignedUrl(picApi, picturePlanKey, viewPath);
  const [pictureFailed, setPictureFailed] = useState<string>('');
  const cropShown = pictureUrl && pictureFailed !== picturePlanKey ? pictureUrl : pictureUrl === undefined ? undefined : null;
  // While a picture is still loading, sentences assume it will arrive when
  // one is planned.
  const hasCrop = cropShown === undefined ? viewPath !== '' : Boolean(cropShown);
  // A crop that failed to load leaves the page as the picture: show it.
  const pageOpen = pagePath !== '' && (showPage || !hasCrop);
  const pagePlanKey = question && !contextQuery.isLoading && pageOpen ? `${question.id}|${pagePath}` : '';
  // The other parts' pictures (the checked part's is `pictureUrl`, above).
  const otherPartPaths: Record<string, string> = {};
  for (const p of partPictures ?? []) if (p.path && !p.current) otherPartPaths[p.id] = p.path;
  const otherPartsKey =
    question && partPictures ? `${question.id}|${Object.entries(otherPartPaths).map(([id, path]) => `${id}:${path}`).join(',')}` : '';
  const otherPartUrls = useSignedUrls(picApi, otherPartsKey, otherPartPaths);
  const pageUrl = useSignedUrl(picApi, pagePlanKey, pagePath);
  // Some pages are saved sideways: the paper's page list says how far to turn this one (page-rotation.ts).
  // Asked only once the page is wanted. A failed ask is "no turn", the page as it was; it is not retried so
  // the page never waits on it.
  const pagesQuery = useQuery({
    queryKey: ['checker-paper-pages', scope, question?.paper_id],
    queryFn: () => api.paperPages(question!.paper_id),
    enabled: Boolean(question?.paper_id) && pagePlanKey !== '',
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const pageRotation: PageRotation = rotationOfPage(pagesQuery.data, pagePlan?.page);
  // The picture and its box must turn together, so the page waits for the turn rather than showing sideways first.
  const pageTurnPending = pagePlanKey !== '' && pagesQuery.isLoading;
  const [pageFailed, setPageFailed] = useState<string>('');
  const pageShown = pageUrl && pageFailed !== pagePlanKey ? pageUrl : pageUrl === undefined ? undefined : null;
  const hasPage = pageShown === undefined ? pagePath !== '' : Boolean(pageShown);
  const hasPicture = hasCrop || hasPage;
  // No crop and no page matched, or both failed to load: the whole paper is
  // shown as a page-flip instead, never a dead end.
  const flipShown = Boolean(picturePlanKey) && !hasPicture && pictureUrl !== undefined && (pagePath === '' || pageUrl !== undefined);
  // The checker can compare against the paper when any of the three is on
  // screen. The guidance says "you cannot see the paper" only when none is.
  const canCompare = hasPicture || flipShown;
  // "Figure missing" tells the checker the diagram is not attached. Once the stored diagram is on screen
  // that sentence is wrong, so the tips are written without it (the diagram block says what to do instead).
  const guidanceFlags = question ? withoutShownFigureFlag(question.flag_reasons, diagramShown.length > 0) : [];
  const whatToCheckLine = question
    ? whatToCheck(guidanceFlags, question.flag_detail, { hasPicture: canCompare })
    : { line: null, detail: null };
  // Every flag has a lane in plain English (checker-lanes.ts). Without a
  // picture the older picture-aware sentences are used instead.
  const laneSummary = question ? describeLanes(guidanceFlags, question.flag_detail) : null;
  useEffect(() => {
    const missing = unmappedCodes(question?.flag_reasons);
    if (missing.length) console.warn('[checker] flag codes with no lane:', missing.join(', '));
  }, [question?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // W14: English questions carry their passage and set text in `source`.
  const english = question ? englishContext(question.source) : null;

  const [mode, setMode] = useState<Mode>('check');
  // Choosing a tool (or finishing one) brings the view back to the part being checked.
  useEffect(() => setFocusPick(null), [mode]);
  // Phone only: which tile is showing (Question, Page or Fix). All hold the
  // same question. It opens on the typed words (the thing being checked). The
  // next question keeps the tile you were on (the owner's bento ask), except
  // Fix, which belongs to the question you were fixing: that goes back to the
  // words so a new question never opens in the middle of an edit.
  const [panel, setPanel] = useState<PanelId>('typed');
  // Which tool opened Fix it ("Fix the words" or "Edit a formula"), for the pressed look.
  const [fixTool, setFixTool] = useState<'fix' | 'formula'>('fix');
  // "Edit a formula": a number that goes up with every press, and whether the
  // editor still has to act on it.
  const [formulaReq, setFormulaReq] = useState<{ n: number; pending: boolean }>({ n: 0, pending: false });
  // Bumped when the text is changed from outside the editor (Move marks out).
  const [editorKey, setEditorKey] = useState(0);
  const [bodyDraft, setBodyDraft] = useState('');
  const [numberDraft, setNumberDraft] = useState('');
  const [marksDraft, setMarksDraft] = useState('');
  const [optionsDraft, setOptionsDraft] = useState<EditableOption[]>([]);
  const [splitAt, setSplitAt] = useState<number | null>(null);
  const [printedTypo, setPrintedTypo] = useState(false);
  const [typoNote, setTypoNote] = useState('');
  // "What the computer changed" on the part card, opened inline.
  const [changesOpen, setChangesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpReason, setHelpReason] = useState('');
  // "Throw away your changes?": asked when Cancel would drop typed work (Esc has its own press-twice guard).
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // What the verifier has answered in this visit, newest last, so Undo knows
  // whether there is anything to take back. The server decides what can
  // really be undone (30 minutes, nobody else touched it).
  const [answered, setAnswered] = useState<AnsweredEntry[]>([]);
  // True from a refused verdict until the next answer: Undo must not take back an answer the student did not just make.
  const [undoHeld, setUndoHeld] = useState(false);
  // A paper that already has done questions can be undone after a refresh or Back (the visit's list is empty then).
  const canUndo = canUndoNow(answered, paperRow?.done, undoHeld);
  // Words a refused fix, or an answer from another tab, took off the screen: shown again for copying.
  const [lostWords, setLostWords] = useState<string | null>(null);
  // When the last open question was skipped and the server took it, until another question is on screen.
  const [skippedLastAt, setSkippedLastAt] = useState<number | null>(null);
  const skippedLeft = skippedLeftState({
    includeSkipped,
    skippedCount,
    remaining: paperRow?.remaining ?? null,
    skippedLastAt,
    listReadAt: papersQuery.dataUpdatedAt,
  });
  const [error, setError] = useState<string | null>(null);
  // The question the checker reopened with Edit: it stays "not Done" until it is saved again, so say so while it is open.
  const [reopenedId, setReopenedId] = useState<string | null>(null);
  // "Are you sure?" for the moves that would throw typed changes away (Skip, Ask the HOD) or leave a reopened question open.
  const [guard, setGuard] = useState<{ title: string; body: string; stay: string; leave: string; run: () => void } | null>(null);
  const online = useOnline();
  // A message that survives moving to the next question (an error that made
  // the page move on, or "Saved").
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);

  /* The boxes belong to ONE question. They are reset while the new question
     renders (React's "adjust state when a prop changes" pattern), not in an
     effect one render later: an effect left a render in which the new
     question sat beside the PREVIOUS question's words, and the Enter / P key
     handler, bound in that very render, saved those words onto the new
     question (release QA 2026-10-11, finding 1). Now no render, and so no
     handler, ever sees a mix.

     Keyed on the fetch, not only the id: after a split the first half comes
     back with the SAME id and a shorter body, and keying on the id alone left
     the old, whole text in the split box (a second split then failed as
     "stale"). */
  const ownerNow = draftOwnerKey(question, questionQuery.dataUpdatedAt);
  // Typed words are kept on this device for this person (checker-drafts.ts); old ones are tidied away once per visit.
  const draftsScope = draftScope(scope, userId);
  useEffect(() => pruneDrafts(), []);
  const [draftFor, setDraftFor] = useState('');
  // Typed work that came back from this browser session, and typed work that
  // belongs to an older version of the question (shown for copying only).
  const [restored, setRestored] = useState(false);
  const [keptTyping, setKeptTyping] = useState<string | null>(null);
  if (draftFor !== ownerNow) {
    setDraftFor(ownerNow);
    if (question) {
      const kept = loadDraft(draftsScope, question, lost);
      const start = kept?.current ? kept.drafts : draftsFromQuestion(question, lost);
      setFixTool('fix');
      setFormulaReq((r) => ({ ...r, pending: false }));
      setBodyDraft(start.body);
      setNumberDraft(start.number);
      setMarksDraft(start.marks);
      setOptionsDraft(start.options ?? []);
      setPrintedTypo(start.printedTypo);
      setTypoNote(start.typoNote);
      setMode(kept?.current ? 'fix' : 'check');
      setRestored(Boolean(kept?.current));
      setKeptTyping(kept && !kept.current ? kept.drafts.body : null);
      setEditorKey((k) => k + 1);
      setPanel((p) => tileForNextQuestion(p));
      setShowPage(false);
      setShowPaper(false);
      setLightbox(null);
      setSplitAt(null);
      setChangesOpen(false);
      setHelpOpen(false);
      setHelpReason('');
      setConfirmCancel(false);
      setGuard(null);
      setError(null);
    }
  }

  // Autosave: what is typed on this question is kept on this device (for a week), so a refresh, closing the tab, the Back
  // buttons or a question that comes back after the lease ran out do not lose it. Removed when it matches the
  // question again, and after every successful answer.
  useEffect(() => {
    if (!question || draftFor !== ownerNow) return;
    const now = { body: bodyDraft, number: numberDraft, marks: marksDraft, printedTypo, typoNote, options: optionsDraft };
    if (sameDrafts(now, draftsFromQuestion(question, lost))) clearDraft(draftsScope, question.id);
    else saveDraft(draftsScope, question, now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyDraft, numberDraft, marksDraft, optionsDraft, printedTypo, typoNote, draftFor, ownerNow]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.tone === 'ok' ? 2500 : 20000);
    return () => clearTimeout(t);
  }, [notice]);

  const typedWordsRef = useRef<string | null>(null);
  useEffect(() => {
    questionRef.current = question;
    typedWordsRef.current = question && draftFor === ownerNow ? typedWordsOnScreen(question.body, bodyDraft) : null;
  });
  // A question on screen means the skipped-last screen no longer applies.
  if (question && skippedLastAt !== null) setSkippedLastAt(null);

  /* Warm the pictures of the questions after this one, once this one is on
     screen (verifier_peek_next_in_paper leases nothing). The picture links and
     the peeked list are forgotten when the paper changes and on sign-out. */
  const lastPrefetchPaper = useRef<string | null>(null);
  useEffect(() => {
    if (!question) return;
    const pid = question.paper_id || paperId;
    if (lastPrefetchPaper.current && lastPrefetchPaper.current !== pid) {
      clearPrefetch();
      clearPictureCache();
    }
    lastPrefetchPaper.current = pid;
    dropWarm(question.id);
    // Two questions after this one are already warm: the peek would only find the same ones again.
    const ahead = warmAhead(pid, question.ord);
    if (ahead.length >= WARM_ENOUGH) {
      warmedRef.current = ahead;
      return;
    }
    void prefetchNext(pid, {
      count: 3,
      preloadPage: false,
      // Dummy mode: nothing may reach Supabase, so the paper's own list stands in for the peek.
      deps: dummy ? offlinePrefetchDeps(api) : undefined,
    }).then((warmed) => {
      warmedRef.current = [...warmed].sort((a, b) => a.ord - b.ord);
    });
  }, [question?.id, paperId, dummy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dummy && !userId) {
      clearPrefetch();
      clearPictureCache();
    }
  }, [userId, dummy]);
  // Leaving the paper (or the page) forgets what was warmed for it.
  useEffect(
    () => () => {
      clearPrefetch();
      clearPictureCache();
    },
    [paperId],
  );

  /* The paper-change cue. The strip appears when the question now on screen
     belongs to a different paper than the one before, and stays for the whole
     of that paper. */
  const [seenPaper, setSeenPaper] = useState<string | null>(null);
  const [stripPaper, setStripPaper] = useState<string | null>(null);
  if (question && question.paper_id && question.paper_id !== seenPaper) {
    setSeenPaper(question.paper_id);
    if (isPaperChange(seenPaper, question.paper_id)) setStripPaper(question.paper_id);
  }
  const stripInfo =
    question && stripPaper != null && stripPaper === question.paper_id
      ? paperStripInfo(papersQuery.data?.find((p) => p.paper_id === question.paper_id) ?? question, papersQuery.data, question.paper_id)
      : null;
  const enterClass = cardEnterClass(reducedMotion);

  // W13 realtime: show as online, and move on if someone else changes the question I have open.
  // My own counter is not read here: it only moves with my own answers, which are counted on screen (checker-counters.ts).
  const refreshCounters = useLiveRefresh(() => {
    // The list of papers is not read on every bit of activity (my own answers cause activity too): it is marked out
    // of date and read when it is next needed.
    qc.invalidateQueries({ queryKey: ['verifier-papers', scope], refetchType: 'none' });
  });
  usePaperReviewChannel({
    enabled: !dummy,
    userId,
    fullName: userName,
    onActivity: (event) => {
      refreshCounters();
      if (!submitting && question && isForeignChangeToOpenQuestion(event, question.id, userId)) {
        setNotice({
          text:
            event.action === 'reclassify'
              ? 'A check moved that question to an admin, so here is the next one.'
              : 'Someone else just changed that question, so here is the next one.',
          tone: 'warn',
        });
        qc.invalidateQueries({ queryKey: ['verifier-next', scope, paperId] });
      } else if (!submitting && question && mayBeMyOtherTabAnswering(event, question.id, userId) && !box.hasQuestion(question.id)) {
        // The same person answered this question from another tab or device. The event cannot say which tab, so look first.
        void checkAnsweredElsewhere(question.id);
      } else if (!question && !submitting && !advancing && pendingHere === 0 && shouldAskForQuestionsAgain(event, paperId, userId)) {
        // Nothing open: activity on this paper by someone else may mean new questions are waiting. My own answers do not:
        // the answer to my last verdict already said whether anything was next.
        qc.invalidateQueries({ queryKey: ['verifier-next', scope, paperId] });
      }
    },
  });

  /** Another tab of mine answered the question this tab still shows: say so, keep any typed words in view, move on. */
  async function checkAnsweredElsewhere(id: string) {
    try {
      const row = (await api.paperQuestions(paperId)).find((q) => q.id === id);
      if (!answeredElsewhere(row) || questionRef.current?.id !== id || isAnswered(id)) return;
      if (typedWordsRef.current) setLostWords(typedWordsRef.current);
      setNotice({ text: ANSWERED_ELSEWHERE_NOTE, tone: 'warn' });
      refresh();
    } catch {
      /* the read failed: leave the screen as it is, a button press is checked by the server anyway */
    }
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['verifier-next', scope, paperId] });
    statsRead.call();
    qc.invalidateQueries({ queryKey: ['verifier-papers', scope] });
    qc.invalidateQueries({ queryKey: ['verifier-paper-questions', scope, paperId] });
  };

  /** The next question of this paper. Its picture starts signing the moment
   *  the row is here, before its context is back. */
  async function fetchNextRow(inc: boolean): Promise<CheckerQuestion | null> {
    const row = await api.nextInPaper(paperId, { includeSkipped: inc });
    if (row) primePicture(api, row);
    return row;
  }

  /** True when this question is already answered (hidden, or a verdict is waiting for it). */
  function isAnswered(id: string): boolean {
    return maskedRef.current.has(id) || box.hasQuestion(id);
  }

  /**
   * Ask the server for the next question the plain way and put it on screen.
   * Only the fallback paths use this (a refused verdict, a missing answer, the
   * Try again button): the normal advance has the next question in the
   * verdict's own answer. A result that arrives after a newer one is dropped.
   */
  async function loadNext(answeredId: string | null, inc: boolean): Promise<boolean> {
    const seq = ++fetchSeq.current;
    try {
      const row = await fetchNextRow(inc);
      if (seq < appliedSeq.current) return true;
      appliedSeq.current = seq;
      qc.setQueryData(keyFor(inc), row);
      if (answeredId) unmask(answeredId);
      if (row) unmask(row.id);
      setNextFailed(false);
      setAdvancing(false);
      setIncoming(null);
      return true;
    } catch (err) {
      if (seq >= appliedSeq.current) {
        // A paper that closed behind the verifier (unassigned, returned, finished) is not a network problem:
        // Try again could never work, so it gets the paper-gone screen. 'none' = the finished screen already says it.
        const problem = nextLoadProblem(err, qc.getQueryData(keyFor(inc)));
        if (problem !== 'none') {
          setFailedKind(problem);
          setNextFailed(true);
        }
        setAdvancing(false);
      }
      return false;
    }
  }

  /**
   * The server took a verdict (also one written before a refresh) and, in the
   * same call, handed back the next question with its context. Put it on
   * screen at once, with nothing more to fetch, unless the person has moved on.
   */
  function ackedVerdict(entry: OutboxEntry, result: VerdictAndNext | null) {
    const ackAt = Date.now();
    clearDraft(draftsScope, entry.questionId);
    setReopenedId((id) => (id === entry.questionId ? null : id));
    countOwnAnswer(entry);
    // The progress bar moves by working the row out here, not by reading the whole list of papers after every
    // answer (verifier_my_papers is slow). The real read happens when the paper runs out, on Undo and on My papers.
    qc.setQueryData<MyPaper[]>(['verifier-papers', scope], (rows) => papersAfterVerdict(rows, entry.paperId, entry.kind));
    qc.invalidateQueries({ queryKey: ['verifier-papers', scope], refetchType: 'none' });
    qc.invalidateQueries({ queryKey: ['verifier-paper-questions', scope, paperId] });
    const inc = entry.payload.includeSkipped ?? includeSkippedRef.current;
    const decision = decideAck({
      entry,
      result,
      screenPaperId: paperId,
      openQuestionId: questionRef.current?.id ?? null,
      answeredIds: new Set([...maskedRef.current, ...box.pendingQuestionIds()]),
      otherPendingHere: box.state().entries.filter((e) => e.paperId === paperId && e.id !== entry.id).length,
    });
    if (decision.kind === 'ignore') {
      // Another paper, or a question is already open: the answer is not wanted.
      // The question just answered stays hidden; its lease on `next` runs out by itself.
      return;
    }
    // Nothing more to show, or the answer did not say: now the list is read for real, and so are the counters (a paper
    // ran out, so the papers count may have moved).
    if (decision.kind === 'fetch' || decision.kind === 'end') {
      qc.invalidateQueries({ queryKey: ['verifier-papers', scope] });
      invalidateStats(true);
    }
    if (decision.kind === 'fetch') {
      void loadNext(entry.questionId, inc).then((ok) => {
        if (ok && entry.kind === 'skip' && qc.getQueryData(keyFor(inc)) === null) setSkippedLastAt(ackAt);
      });
      return;
    }
    const next = decision.kind === 'show' ? decision.next : null;
    // The skipped question is still on the paper, but the papers list says "skipped 0" until it is read again.
    if (!next && entry.kind === 'skip') setSkippedLastAt(ackAt);
    appliedSeq.current = ++fetchSeq.current; // anything older still on its way must not replace this
    if (next) {
      primePicture(api, next);
      // Its context came with it: seed the cache so the screen does not ask again.
      qc.setQueryData(['checker-question-context', scope, next.id], next.context);
      // So did the computer's number and the stored diagrams, when the server sent them (nothing is seeded when it did not).
      seedNextQuestion(qc, scope, next);
    }
    qc.setQueryData(keyFor(inc), next);
    unmask(entry.questionId);
    if (next) unmask(next.id);
    setNextFailed(false);
    setAdvancing(false);
    setIncoming(null);
  }

  /** The server refused a verdict for good (the lease ran out, someone else changed the question). */
  function rejectedVerdict(entry: OutboxEntry, err: unknown) {
    const advice = checkerErrorAdvice(err);
    setNotice({
      text:
        entry.attempts > 0 && !isConfirmedNotSaved(err)
          ? 'Your last answer may already have been saved. If that question comes back, answer it again.'
          : advice.message,
      tone: 'warn',
    });
    unmask(entry.questionId);
    // The refused answer is no answer: Undo must not point at anything before it.
    setAnswered((a) => forgetAnswered(a, entry.questionId));
    setUndoHeld(true);
    const words = typedWordsOfVerdict(entry.kind, entry.payload);
    if (entry.paperId !== paperId) {
      if (words) setLostWords(words);
      return;
    }
    const inc = includeSkippedRef.current;
    void loadNext(entry.questionId, inc).then(() => {
      // The same question coming back has its words in the editor already; otherwise keep them in view.
      const back = qc.getQueryData<CheckerQuestion | null>(keyFor(inc));
      if (words && back?.id !== entry.questionId) setLostWords(words);
    });
  }

  /** Close the Ask the HOD sheet. A message set inside it ("Say what is wrong with it first") must not stay on the bar. */
  function closeHelp() {
    setHelpOpen(false);
    setError(null);
  }

  function retryNext() {
    setNextFailed(false);
    setAdvancing(true);
    void loadNext(null, includeSkippedRef.current);
  }

  /**
   * One verdict: write it to the outbox, hide the card at once and bring the
   * next question up. False when it was refused (nothing is open, the question
   * already has a verdict, or a save is in the same tick).
   */
  function submitVerdict(kind: VerdictKind, payload: VerdictPayload, okText: string, inc: boolean, afterQueued?: () => void): boolean {
    if (!question || busyRef.current || isAnswered(question.id)) return false;
    const entry = box.enqueue({ questionId: question.id, paperId, kind, payload: { ...payload, includeSkipped: inc } });
    if (!entry) return false;
    mask(question.id);
    const ahead = warmedRef.current.find((w) => w.questionId !== question.id && !isAnswered(w.questionId));
    setIncoming(ahead ? { id: ahead.questionId, pictureUrl: ahead.snippetUrl } : null);
    setAdvancing(true);
    setNextFailed(false);
    setError(null);
    setAnswered((a) => recordAnswered(a, question.id, kind));
    setUndoHeld(false);
    setNotice({ text: okText, tone: 'ok' });
    afterQueued?.();
    return true;
  }

  const blank = question ? isBlankBody(question.body) : false;
  const garbled = question ? looksGarbled(question.body, question.subject).garbled : false;
  // Split is offered on every question that has words (owner, 8 Oct 2026):
  // an OR between two questions is not always flagged.
  const splitOffered = question ? !blank : false;
  const orOnly = question ? isOrOnlyBody(question.body) : false;
  const edited = question ? isEdited(question, { body: bodyDraft, number: numberDraft, marks: marksDraft, options: optionsDraft }) : false;
  // An empty question can never be "right" as it is; only after the checker
  // typed its words in from the picture.
  // A row that is only the word OR is not a question either: use the OR action.
  const canPass = question ? !isBlankBody(bodyDraft) && !isOrOnlyBody(bodyDraft) : false;
  const marksInvalid = marksDraft.trim() !== '' && !(Number.isFinite(Number(marksDraft)) && Number(marksDraft) >= 0);
  // Anything typed that Cancel would throw away (the same boxes the autosaved draft holds).
  const unsavedEdit = question
    ? !sameDrafts({ body: bodyDraft, number: numberDraft, marks: marksDraft, printedTypo, typoNote, options: optionsDraft }, draftsFromQuestion(question, lost))
    : false;
  const escArmedRef = useRef<number | null>(null);
  const showBigEditWarning = mode === 'fix' && question ? bigEdit(question.body ?? '', bodyDraft) : false;

  // A second click in the same tick, before React has shown "Saving...", must
  // not send a second request.
  const busyRef = useRef(false);

  /** Runs one answer. True when the server took it; a typed draft for the
   *  question is only dropped then (`dropDraft`), never on a failure. */
  async function run(action: () => Promise<unknown>, okText: string, kind: string, questionId: string, dropDraft = false): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await action();
      if (dropDraft) clearDraft(draftsScope, questionId);
      setAnswered((a) => recordAnswered(a, questionId, kind));
      setUndoHeld(false);
      setNotice({ text: okText, tone: 'ok' });
      refresh();
      return true;
    } catch (err) {
      const advice = checkerErrorAdvice(err);
      if (advice.moveOn) {
        setNotice({ text: advice.message, tone: 'warn' });
        refresh();
      } else {
        setError(advice.message);
      }
      return false;
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  function doPass() {
    if (!question || submitting) return;
    if (!canPass) {
      setError('This question has no words, so it cannot be marked as right. Press Ask the HOD.');
      return;
    }
    if (marksInvalid) {
      setError('Marks must be a number, like 2 or 0.5.');
      return;
    }
    // One place decides pass or fix and what a fix sends (checker-drafts.ts):
    // words that were not touched are never sent, and drafts that belong to
    // another question are refused.
    const plan = planAnswer(
      { question, drafts: { body: bodyDraft, number: numberDraft, marks: marksDraft, printedTypo, typoNote, options: optionsDraft }, draftsFor: draftFor, mode },
      ownerNow,
    );
    if (plan.kind === 'refuse') {
      setError('This question changed while you were editing, so nothing was saved. Check the words again, then press Looks right.');
      return;
    }
    if (plan.kind === 'fix') {
      // Logged because it changes what gets stored, even though it is always
      // the same removal a checker could have made by hand.
      if (plan.strippedPrefix) {
        console.info('[checker] stripped repeated leading number on save', {
          questionId: question.id,
          displayNumber: plan.patch.display_number,
          removed: plan.strippedPrefix,
        });
      }
      const typo = plan.printedTypo;
      const typoProblem = typoSaveProblem(typo, plan.bodyChanged);
      if (typoProblem) {
        setError(typoProblem);
        return;
      }
      // plan.patch.body is null unless the words were edited, so fixing
      // only the marks or the number can never rewrite the question.
      // The version this checker saw: a save over a newer version is
      // refused (40001) instead of silently overwriting it. The typed draft
      // is dropped when the server takes the save (ackedVerdict), never before.
      submitVerdict(
        'fix',
        { patch: plan.patch, version: question.version, printedTypo: typo, typoNote: typo ? typoNote : null },
        typo ? 'Saved with the typo corrected.' : 'Saved.',
        includeSkipped,
      );
    } else {
      submitVerdict('pass', { version: question.version }, 'Marked as right.', includeSkipped);
    }
  }

  async function doOrSeparator() {
    if (!question || submitting || !orOnly) return;
    await run(() => api.markOrSeparator(question.id), OR_ONLY_DONE, 'or_separator', question.id);
  }

  async function doSplit() {
    if (!question || submitting || !canSplitAt(bodyDraft, splitAt)) return;
    await run(() => api.splitQuestion(question.id, bodyDraft, splitAt!), 'Split into two. Both will be checked again.', 'split', question.id, true);
  }

  function doAskForHelp(reason: string) {
    if (!question || submitting) return;
    submitVerdict('ask_help', { reason: reason.trim() || ASK_HELP_NO_REASON }, 'Sent to your HOD.', includeSkipped, () => setHelpOpen(false));
  }

  // "Send back to the computer": for a question that is badly wrong. It does NOT go to the AI at once: it goes to the
  // HOD, who says yes or no. A reason is required (the server refuses under 5 characters), so ask before sending.
  function doAskForAiRedo(reason: string) {
    if (!question || submitting) return;
    const why = reason.trim();
    if (why.length < MIN_AI_REDO_REASON) {
      setError('Say what is wrong with it first. A few words is enough.');
      return;
    }
    submitVerdict('ask_ai_redo', { reason: why }, 'Sent to your HOD. If they agree, the computer will read it again.', includeSkipped, () => setHelpOpen(false));
  }

  /** Skip and Ask the HOD throw typed changes away: ask first, the way Cancel does (audit CK-03, 27 Nov 2026). */
  function guardEdit(what: 'skip' | 'help', run: () => void) {
    if (mode === 'fix' && unsavedEdit) {
      setGuard({
        title: 'Leave your changes behind?',
        body:
          what === 'skip'
            ? 'You typed changes on this question. If you skip it they are thrown away, and the question stays as it was.'
            : 'You typed changes on this question. If you ask the HOD they are thrown away: the HOD sees the question as it was stored.',
        stay: 'Keep editing',
        leave: what === 'skip' ? 'Yes, skip it' : 'Yes, ask the HOD',
        run,
      });
      return;
    }
    run();
  }

  /** The back arrow: a question reopened with Edit stays open for checking if the checker walks away from it. */
  function goBack() {
    if (question && reopenedId === question.id && !isAnswered(question.id)) {
      setGuard({
        title: 'Go back without saving?',
        body: 'You reopened this question to change it. If you go back now it stays open for checking, and the paper is not finished until you save it again.',
        stay: 'Stay here',
        leave: 'Yes, go back',
        run: onExit,
      });
      return;
    }
    onExit();
  }

  // Skip is always available, also on the last question left. A skipped
  // question stays on this paper for later; the verifier can go to other papers.
  function doSkip() {
    if (!question || submitting) return;
    // Skipping while going through the skipped ones sends it back to waiting.
    submitVerdict('skip', {}, 'Skipped. It stays on this paper for later.', false, () => setIncludeSkipped(false));
  }

  // Take back the last answer (verifier_undo_last). The server decides what is
  // allowed; its refusal is a plain sentence, shown as it is.
  async function doUndo() {
    if (submitting || !canUndo) return;
    setSubmitting(true);
    setError(null);
    try {
      // Undo works on the last answer the SERVER has, so the ones still on
      // their way go first.
      if (!(await box.flush())) {
        setError('Your last answer is still being saved. Try again in a moment.');
        return;
      }
      const result = await api.undoLast(paperId);
      // A fix that is taken back takes its changes with it (the words, the number, the marks, the options): say so,
      // instead of the changes simply being gone (audit, 26 Nov 2026).
      const undidFix = answered.slice(-1)[0]?.kind === 'fix';
      setAnswered((a) => a.slice(0, -1));
      // Anything still on its way is older than this and must not replace it.
      appliedSeq.current = ++fetchSeq.current;
      unmask(result.question_id);
      // Taken back: it no longer counts, and answering it again counts once more (the real number is read just below).
      countedRef.current.delete(result.question_id);
      primePicture(api, result.question);
      qc.setQueryData(nextKey, result.question);
      setAdvancing(false);
      setNextFailed(false);
      setIncoming(null);
      invalidateStats(true);
      qc.invalidateQueries({ queryKey: ['verifier-papers', scope] });
      qc.invalidateQueries({ queryKey: ['verifier-paper-questions', scope, paperId] });
      setNotice({ text: undidFix ? UNDONE_FIX_NOTE : UNDONE_NOTE, tone: 'ok' });
    } catch (err) {
      setError(undoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function cancelEdit() {
    if (!question) return;
    const start = draftsFromQuestion(question, lost);
    setBodyDraft(start.body);
    setNumberDraft(start.number);
    setMarksDraft(start.marks);
    setOptionsDraft(start.options ?? []);
    setSplitAt(null);
    setPrintedTypo(false);
    setTypoNote('');
    setFormulaReq((r) => ({ ...r, pending: false }));
    setFixTool('fix');
    setRestored(false);
    setMode('check');
  }

  /** Cancel pressed (the bar's or the card's): typed changes are not thrown away without asking first. */
  function requestCancel() {
    if (submitting) return;
    if (mode === 'fix' && unsavedEdit) setConfirmCancel(true);
    else cancelEdit();
  }

  /** Open Fix it: the part card turns into the editor in place. On a phone the Question tile is the one with the card. */
  function startFix(tool: 'fix' | 'formula' = 'fix') {
    setSplitAt(null);
    setFixTool(tool);
    setMode('fix');
    setPanel('typed');
  }

  function startSplit() {
    setMode('split');
    setPanel('typed');
  }

  /** One of the four tools under the typed words. */
  function pickTool(id: CheckerToolId, available: boolean) {
    if (submitting) return;
    if (!available) {
      setNotice({ text: toolById(id).unavailable, tone: 'warn' });
      return;
    }
    // Split and the OR tool act on the stored question, so a Fix it draft
    // with changes in it must be saved or cancelled first, not lost.
    const blocked = toolBlockedByUnsavedEdit(id, mode, edited);
    if (blocked) {
      setNotice({ text: blocked, tone: 'warn' });
      return;
    }
    if (id === 'fix') startFix('fix');
    else if (id === 'formula') {
      startFix('formula');
      setFormulaReq((r) => ({ n: r.n + 1, pending: true }));
    } else if (id === 'split') {
      if (mode === 'split') cancelEdit();
      else startSplit();
    } else void doOrSeparator();
  }

  /** Cut the marks token out of the words and put its number in the Marks box. */
  function moveMarks() {
    const moved = moveMarksOut(bodyDraft);
    if (!moved) return;
    setBodyDraft(moved.body);
    setMarksDraft(String(moved.marks));
    setEditorKey((k) => k + 1);
    startFix(fixTool);
  }

  function onSplitCaret(el: HTMLTextAreaElement) {
    setSplitAt(codePointOffset(el.value, el.selectionStart));
  }

  /* First-visit walkthrough. It only starts once the real question is on
     screen and the subject picker is out of the way, so it never delays or
     covers the load. Shown once per account per browser; `?tour=1` (from
     Help) replays it. */
  const [tourOpen, setTourOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const tourUserId = dummy ? 'dummy' : (userId ?? '');
  useEffect(() => {
    if (tourOpen || !question || !tourUserId) return;
    if (searchParams.get(CHECKER_TOUR_PARAM) === '1') {
      setTourOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete(CHECKER_TOUR_PARAM);
      setSearchParams(next, { replace: true });
      return;
    }
    if (!hasSeenWalkthrough(tourUserId)) setTourOpen(true);
  }, [tourOpen, question, tourUserId, searchParams, setSearchParams]);

  function closeTour() {
    setTourOpen(false);
    if (tourUserId) markWalkthroughSeen(tourUserId);
  }

  /* Keyboard shortcuts. The listener is added ONCE and always calls the
     handler of the latest render (through the ref), so it can never act on
     a question or a draft from an earlier render. */
  function onKeyDown(e: KeyboardEvent) {
    // The full-screen picture has its own Escape; nothing is answered behind it.
    if (submitting || tourOpen || lightbox || suspended) return;
    // A held-down key is one press: it must not answer the card after this one.
    if (e.repeat) return;
    if (helpOpen) {
      if (e.key === 'Escape') setHelpOpen(false);
      return;
    }
    // The "Throw away your changes?" dialogs handle their own keys (Esc keeps editing).
    if (confirmCancel || guard) return;
    if (e.key === 'Escape' && mode !== 'check') {
      e.preventDefault();
      // Typed changes are not thrown away by one stray Esc: the first press asks, a second one soon after cancels.
      const step = escapeStep(unsavedEdit, escArmedRef.current, Date.now());
      if (step === 'confirm') {
        escArmedRef.current = Date.now();
        setNotice({ text: ESC_AGAIN_NOTICE, tone: 'warn' });
        setTimeout(() => setNotice((n) => (n?.text === ESC_AGAIN_NOTICE ? null : n)), ESC_CONFIRM_MS);
        return;
      }
      escArmedRef.current = null;
      setNotice((n) => (n?.text === ESC_AGAIN_NOTICE ? null : n));
      cancelEdit();
      return;
    }
    const action = matchCheckerKeyboardEvent(e);
    if (!action || !question || mode !== 'check') return;
    // The boxes must belong to the question on screen (they always do after a
    // render; this is the belt to the braces above).
    if (draftFor !== ownerNow) return;
    if (action === 'pass' && canPass) {
      e.preventDefault();
      doPass();
    } else if (action === 'fix') {
      e.preventDefault();
      startFix('fix');
    } else if (action === 'split' && splitOffered) {
      e.preventDefault();
      startSplit();
    } else if (action === 'help') {
      e.preventDefault();
      setHelpOpen(true);
    } else if (action === 'skip') {
      e.preventDefault();
      doSkip();
    } else if (action === 'undo' && canUndo) {
      e.preventDefault();
      void doUndo();
    }
  }
  const keyHandlerRef = useRef(onKeyDown);
  useEffect(() => {
    keyHandlerRef.current = onKeyDown;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const metaChips = question
    ? [
        question.subject,
        question.cls ? `Class ${question.cls}` : null,
        question.school,
        question.year,
      ].filter((x): x is string => Boolean(x))
    : [];

  // Rewind: enabled once the verifier has answered something in this visit, or the paper already has done
  // questions (after a refresh); held off after a refused answer (canUndoNow). Also shown on the "done" screens, where the last answer is the one most
  // often clicked by mistake. On a phone it says "Undo" (an icon alone was not understood, audit 26 Nov 2026).
  // Switched off it still takes a tap (aria-disabled, not disabled): the tap says why, in the message area, because a
  // phone has no hover to show the tooltip.
  const undoOff = !canUndo;
  const stepBlocked = lastStepCannotBeUndone(answered);
  const undoButton = (
    <button
      type="button"
      onClick={() => {
        if (submitting) return;
        if (undoOff) {
          setNotice({ text: undoTitle(false, undoHeld, stepBlocked), tone: 'warn' });
          return;
        }
        void doUndo();
      }}
      disabled={submitting}
      aria-disabled={undoOff || undefined}
      data-testid="undo-last"
      data-tour="undo"
      aria-label="Undo last"
      title={undoTitle(canUndo, undoHeld, stepBlocked)}
      className="tap-44 order-3 inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-muted px-3 text-[14px] font-bold text-warm-secondary transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-disabled aria-disabled:cursor-not-allowed aria-disabled:opacity-disabled aria-disabled:active:scale-100 md:order-none md:gap-2 md:px-4 md:text-[15px]"
    >
      <Undo2 className={ACTION_ICON_CLASS} aria-hidden="true" />
      <span className="md:hidden">Undo</span>
      <span className="hidden md:inline">Undo last</span>
    </button>
  );

  /* The top tile: ONE calm row (owner, 12 Oct 2026: "too crammed"). A back
     arrow to the paper's questions, which paper, how far through it, the
     unsaved-answers chip when there is one, and one Menu button. Every other
     way out (my papers, admin, the HOD desk) and the day's counts are in the
     Menu. Only the title may shrink and cut off; it carries the whole name as
     its tooltip. On a phone the progress bar is a thin line along the foot of
     the tile. */
  // Said to a screen reader inside the message after an answer, once the next question is on screen.
  const nowUpLine = question && progress ? `Question ${progress.position} of ${progress.total} is up.` : null;

  const topTile = (
    <div
      data-tour="paper"
      data-testid="verify-header"
      className="relative shrink-0 overflow-hidden rounded-[20px] border border-warm-hairline bg-card px-3 py-2 md:rounded-[18px] md:px-4"
    >
      <div className="flex flex-nowrap items-center gap-3 md:gap-4">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to this paper's questions"
          title="Back to this paper's questions"
          data-testid="back-to-questions"
          className="tap-44 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted text-warm-secondary transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1 md:flex-none md:basis-[34%]">
          <p className="truncate text-[12px] font-semibold uppercase tracking-[.04em] text-warm-meta">
            Checking
            {question ? (
              <span className="ml-2 inline-flex gap-1 align-middle normal-case tracking-normal">
                <DebugId label="question" value={question.id} />
                <DebugId label="paper" value={question.paper_id} />
                <DebugFacts
                  facts={{
                    version: question.version,
                    flags: question.flag_reasons,
                    page: typeof question.source?.page === 'number' ? question.source.page : null,
                    'page verified': typeof question.source?.page_verified === 'boolean' ? question.source.page_verified : null,
                    align: typeof question.source?.align_score === 'number' ? question.source.align_score : null,
                  }}
                />
              </span>
            ) : null}
          </p>
          {/* On a phone the name may take two lines ("Mathematics, Clas..." told nobody which paper); one line from md up. */}
          <h2 className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-foreground md:truncate" title={currentPaperLabel} data-testid="verify-title">
            {currentPaperLabel}
          </h2>
        </div>
        {progress && question ? (
          <>
            <p className="shrink-0 whitespace-nowrap text-[13px] font-semibold tabular-nums text-foreground" aria-live="polite">
              {progress.label}
            </p>
            <div
              className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-muted md:static md:h-2 md:min-w-[48px] md:flex-1 md:rounded-full"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
              aria-label={progress.label}
            >
              <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${Math.max(progress.percent, 4)}%` }} />
            </div>
          </>
        ) : (
          <div className="hidden md:block md:flex-1" aria-hidden="true" />
        )}
        {/* On a phone there is no room up here: the full note sits above the buttons instead (the action bar). */}
        <SaveStatusChip compact className="hidden md:flex" waiting={outboxState.entries.length} failing={outboxState.failing} authTrouble={outboxState.authTrouble} onRetry={box.retryNow} />
        {toolbar ? <div className="flex shrink-0 items-center">{toolbar}</div> : null}
      </div>
    </div>
  );

  /* The action bar: always visible, under the tiles. On a phone it is two rows
     (the two big answers, then undo, ask and skip) pinned to the bottom; on a
     tablet and up one row. */
  const actionBarShell = (children: ReactNode, testId?: string) => (
    // Action footer: sticky so the buttons stay under the thumb, and outside the
    // scrolling tiles so a long question can never push them off the screen.
    <div
      data-testid={testId ?? 'action-bar'}
      className="sticky bottom-0 z-10 shrink-0 rounded-[20px] border border-warm-hairline bg-card p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:rounded-[18px]"
    >
      {children}
    </div>
  );

  const answerButtonClass = 'order-1 min-w-0 basis-[calc(50%-4px)] grow px-3 md:order-none md:basis-auto md:grow-0 md:px-5 md:py-2';
  const smallButtonClass = 'min-w-0 grow px-2 text-[14px] md:grow-0 md:basis-auto md:px-5 md:py-2 md:text-[15px]';

  // The offline note and the "Not saved yet" chip, beside the buttons. Shown while an answer is being sent too (audit CK-06,
  // 27 Nov 2026: on a phone the card went grey with no word at all while the connection was down).
  const saveNotes = !online ? (
    <div role="status" data-testid="offline-note" className="mb-2 rounded-[12px] bg-brand-subtle px-3 py-2 text-[14px] font-semibold text-foreground">
      You are offline. Answers stay on this device and are sent when the connection is back.
    </div>
  ) : (
    <SaveStatusChip className="mb-2 md:hidden" waiting={outboxState.entries.length} failing={outboxState.failing} authTrouble={outboxState.authTrouble} onRetry={box.retryNow} />
  );

  const actionBar =
    question && !nextIsError
      ? actionBarShell(
          <>
            {/* A save that failed says so right here, beside the buttons, not
                at the top of a long page. */}
            {saveNotes}
            {error ? (
              <div role="alert" data-testid="save-error" className="mb-2 rounded-[12px] bg-destructive/10 px-3 py-2 text-[14px] text-destructive">
                {error}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
              {undoButton}
              {mode === 'split' ? (
                <>
                  <ActionButton
                    tone="mint"
                    className={answerButtonClass}
                    onClick={doSplit}
                    disabled={!canSplitAt(bodyDraft, splitAt) || submitting}
                  >
                    <Check className={ACTION_ICON_CLASS} aria-hidden="true" />
                    {submitting ? 'Saving...' : 'Split here'}
                  </ActionButton>
                  <ActionButton tone="muted" className={answerButtonClass} onClick={cancelEdit} disabled={submitting}>
                    <X className={ACTION_ICON_CLASS} aria-hidden="true" />
                    Cancel
                  </ActionButton>
                </>
              ) : (
                <>
                  <ActionButton
                    tourId="pass"
                    tone={blank && !lost && mode === 'check' ? 'muted' : 'mint'}
                    className={answerButtonClass}
                    onClick={doPass}
                    disabled={submitting}
                    // Switched off it still takes a tap: doPass says why beside the buttons (no hover on a phone).
                    ariaDisabled={!canPass || marksInvalid}
                    title={
                      !canPass
                        ? 'This question has no words, so it cannot be marked as right'
                        : marksInvalid
                          ? 'Marks must be a number, like 2 or 0.5'
                          : 'Looks right (Enter or P)'
                    }
                  >
                    <Check className={ACTION_ICON_CLASS} aria-hidden="true" />
                    {submitting
                      ? 'Saving...'
                      : mode === 'fix'
                        ? edited
                          ? 'Save, now it matches'
                          : 'Looks right'
                        : lost
                          ? LOST_TEXT_CONFIRM
                          : 'Looks right'}
                  </ActionButton>
                  {mode === 'check' ? (
                    <ActionButton tourId="fix" tone="dark" className={answerButtonClass} onClick={() => startFix('fix')} disabled={submitting} title="Fix it (F)">
                      <Pencil className={ACTION_ICON_CLASS} aria-hidden="true" />
                      Fix it
                    </ActionButton>
                  ) : (
                    <ActionButton tone="muted" className={answerButtonClass} onClick={requestCancel} disabled={submitting} title="Cancel (Esc)">
                      <X className={ACTION_ICON_CLASS} aria-hidden="true" />
                      Cancel
                    </ActionButton>
                  )}
                  <ActionButton
                    tourId="help"
                    tone="outline"
                    className={cn('order-4 md:order-none', smallButtonClass)}
                    onClick={() => guardEdit('help', () => setHelpOpen(true))}
                    disabled={submitting}
                    title="Ask the HOD (H)"
                  >
                    <CircleHelp className={ACTION_ICON_CLASS} aria-hidden="true" />
                    Ask the HOD
                  </ActionButton>
                  <ActionButton
                    tourId="skip"
                    tone="muted"
                    className={cn('order-5 md:order-none', smallButtonClass)}
                    onClick={() => guardEdit('skip', doSkip)}
                    disabled={submitting}
                    ariaLabel="Skip this question"
                    title="Skip this question (K)"
                  >
                    <SkipForward className={ACTION_ICON_CLASS} aria-hidden="true" />
                    Skip
                  </ActionButton>
                </>
              )}
              <span className="order-6 ml-auto hidden md:order-none md:inline-flex">
                <ShortcutsPopover canSplit={splitOffered} canPass={canPass} canUndo={canUndo} editing={mode !== 'check'} />
              </span>
            </div>
          </>,
        )
      : null;

  const incomingBar =
    showIncoming && !nextFailed
      ? actionBarShell(
          <>
          {saveNotes}
          <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
            {undoButton}
            <ActionButton tone="mint" className={answerButtonClass} onClick={() => undefined} disabled>
              <Check className={ACTION_ICON_CLASS} aria-hidden="true" />
              Looks right
            </ActionButton>
            <ActionButton tone="dark" className={answerButtonClass} onClick={() => undefined} disabled>
              <Pencil className={ACTION_ICON_CLASS} aria-hidden="true" />
              Fix it
            </ActionButton>
            <ActionButton tone="outline" className={cn('order-4 md:order-none', smallButtonClass)} onClick={() => undefined} disabled>
              <CircleHelp className={ACTION_ICON_CLASS} aria-hidden="true" />
              Ask the HOD
            </ActionButton>
            <ActionButton tone="muted" className={cn('order-5 md:order-none', smallButtonClass)} onClick={() => undefined} disabled>
              <SkipForward className={ACTION_ICON_CLASS} aria-hidden="true" />
              Skip
            </ActionButton>
          </div>
          </>,
          'incoming-footer',
        )
      : null;

  /* The question card: every tile for the question on screen. Built only when
     there is a question. Tablet and up it is a grid that fits the screen (the
     words on the left, the printed paper on the right); on a phone the same
     pieces are three swipeable tiles. */
  const card = question
    ? (() => {
        const editingHere = mode === 'fix';

        const metaList = (
          // The same four facts are in the top tile's title, so a phone and a short tablet or laptop screen drop them here to give the words the room.
          <ul className="hidden flex-wrap items-center gap-1.5 md:flex md:[@media(max-height:799px)]:hidden" aria-label="About this question" data-testid="question-meta">
            {metaChips.map((c) => (
              <li key={c} className="rounded-full bg-muted px-3 py-1 text-[12px] font-semibold text-warm-secondary">
                {c}
              </li>
            ))}
          </ul>
        );

        /** Question number and marks as chips (the boxes to change them are under the words, in the part card), then the subject, class, school and year. */
        const questionTop = (
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <QuestionChips
              className="mb-0"
              number={editingHere ? numberDraft || null : (question.display_number ?? null)}
              marks={editingHere && marksDraft.trim() !== '' && !marksInvalid ? Number(marksDraft) : (question.marks ?? null)}
              editing={false}
              numberDraft={numberDraft}
              marksDraft={marksDraft}
              onNumber={setNumberDraft}
              onMarks={setMarksDraft}
              marksInvalid={marksInvalid}
              disabled={submitting}
            />
            {metaChips.length > 0 ? metaList : null}
          </div>
        );

        // How to check: quiet guidance, never a card. The comparison (what the
        // computer typed, the printed paper) is the job.
        const guidance =
          canCompare && laneSummary && (laneSummary.blocks.length > 0 || laneSummary.unmapped.length > 0) ? (
            <CheckGuidance summary={laneSummary} className="mb-0" />
          ) : whatToCheckLine.line ? (
            <CheckGuidance line={whatToCheckLine.line} detail={whatToCheckLine.detail} className="mb-0" />
          ) : null;

        /** Things that need doing before the words can be judged. They are rare, and they sit ABOVE the part card. */
        const alerts = (
          <>
            {keptTyping !== null ? (
              <div role="note" className="mb-3 rounded-[10px] bg-destructive/10 p-3" data-testid="kept-typing">
                <p className="text-[14px] font-semibold text-foreground">What you typed was not saved</p>
                <p className="mt-0.5 text-[13px] leading-snug text-warm-secondary">
                  This question changed after you typed this, so it was not put back. Copy anything you still need, then check the question as it is now.
                </p>
                <textarea
                  readOnly
                  value={keptTyping}
                  rows={4}
                  aria-label="What you typed earlier"
                  className="mt-2 w-full rounded-[8px] bg-card p-3 text-[16px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
                />
                <div className="mt-2">
                  <ActionButton tone="muted" onClick={() => setKeptTyping(null)}>
                    Done, hide this
                  </ActionButton>
                </div>
              </div>
            ) : null}

            {lost ? (
              <Callout tone="warn" title={LOST_TEXT_TITLE}>
                {LOST_TEXT_NOTE}
              </Callout>
            ) : blank && question?.flag_reasons?.includes('incomplete_text') ? (
              <Callout tone="warn" title="The words did not come through">
                Look at the page and press Fix it to type them. If the page does not show them either, press Ask the HOD.
              </Callout>
            ) : blank ? (
              <Callout tone="warn" title="There are no words to check here">
                The computer may have read this question together with another one. If the page shows the words, press Fix
                it and type them in. If it does not, press Ask the HOD and your HOD will sort it out.
              </Callout>
            ) : garbled ? (
              <Callout tone="warn" title="These words look scrambled">
                Do not try to retype them. Press Ask the HOD and your HOD will fix it from the paper.
              </Callout>
            ) : null}

            {orOnly && mode === 'check' ? (
              <Callout tone="warn" title={OR_ONLY_TITLE}>
                {OR_ONLY_NOTE}
                <span className="mt-2 block">
                  <ActionButton tone="brand" onClick={() => void doOrSeparator()} disabled={submitting}>
                    {OR_ONLY_BUTTON}
                  </ActionButton>
                </span>
              </Callout>
            ) : null}
          </>
        );

        /* The question as the paper has it, around the part being checked (owner, 12 Oct 2026:
           "show the entire paper question, not just the sub-part"). All of it is plain, calm
           reading with no box of its own; only the checked part is a card. */
        const marksHint =
          mode !== 'split' && !blank ? (
            <MarksInsideHint body={bodyDraft} currentMarks={marksDraft} onMove={moveMarks} disabled={submitting} />
          ) : null;

        // W14: the passage an English question is about, whole, in the pane's one scroll area.
        const passageBlock = english?.passage ? (
          <div className="mb-3 border-l-2 border-warm-hairline pl-3" data-testid="context-passage">
            <p className="mb-1 text-[12px] font-semibold text-warm-meta">{passageHeading(english.passage.kind)}</p>
            <MathText text={english.passage.text} className="break-words text-[15px] leading-relaxed text-foreground" />
            {english.setText ? <p className="mt-1 text-[12px] text-warm-secondary">From: {english.setText}</p> : null}
          </div>
        ) : english?.setText ? (
          <p className="mb-3 text-[12px] text-warm-secondary">From: {english.setText}</p>
        ) : null;

        const instructionsBlock = question.instructions ? (
          <div className="mb-3" data-testid="context-instructions">
            <MathText text={question.instructions} className="text-[14px] italic leading-relaxed text-warm-secondary" />
          </div>
        ) : null;

        const contextRows = partRows;

        /** The one line above the card while it is being edited, with the full rules behind the info icon. */
        const rulesLine =
          mode === 'fix' ? (
            <div className="mb-2 flex flex-col gap-1.5" data-testid="fix-rules">
              {restored ? (
                <p role="status" className="rounded-[10px] bg-brand-subtle px-3 py-1.5 text-[13px] font-semibold text-foreground">
                  We kept what you typed last time. Check it, then save it or press Cancel.
                </p>
              ) : null}
              <div className="flex items-center gap-1">
                <p className="min-w-0 text-[13px] font-semibold leading-snug text-foreground">{printedTypo ? TYPO_RULE_TITLE : FIX_RULE_LINE}</p>
                <RulesInfo />
              </div>
            </div>
          ) : null;

        const changesChip = (
          <ChangesChip source={question.source} rawOcr={question.raw_ocr} open={changesOpen} onToggle={() => setChangesOpen((v) => !v)} />
        );
        const changesPanel = changesOpen ? <ChangesPanel source={question.source} rawOcr={question.raw_ocr} /> : null;

        /** What sits under the words while the card is the editor: number and marks, the typo box, notes. */
        const editFooter = (
          <>
            {/* Phone only: Save and Cancel right under the words. The screen is locked to the phone's height, so the
                keyboard can cover the bar at the bottom; these stay next to what is being typed (audit, 26 Nov 2026). */}
            <div className="flex flex-col gap-1.5 md:hidden" data-testid="fix-save-inline">
              {error ? (
                // The same words as the alert in the bar below (that one is read out; this one is only seen).
                <p aria-hidden="true" className="rounded-[10px] bg-destructive/10 px-3 py-1.5 text-[13px] text-destructive">
                  {error}
                </p>
              ) : null}
              <div className="flex gap-2">
                <ActionButton
                  tone="mint"
                  className="min-w-0 flex-1 px-3"
                  onClick={doPass}
                  disabled={submitting}
                  ariaDisabled={!canPass || marksInvalid}
                >
                  <Check className={ACTION_ICON_CLASS} aria-hidden="true" />
                  {submitting ? 'Saving...' : edited ? 'Save' : 'Looks right'}
                </ActionButton>
                <ActionButton tone="muted" className="min-w-0 flex-1 px-3" onClick={requestCancel} disabled={submitting}>
                  <X className={ACTION_ICON_CLASS} aria-hidden="true" />
                  Cancel
                </ActionButton>
              </div>
            </div>
            <QuestionChips
              className="mb-0"
              number={numberDraft || null}
              marks={null}
              editing
              numberDraft={numberDraft}
              marksDraft={marksDraft}
              onNumber={setNumberDraft}
              onMarks={setMarksDraft}
              marksInvalid={marksInvalid}
              disabled={submitting}
            />
            {/* Owner round 24: a student may correct a typo printed on
                the paper. Off by default; the printed version is kept
                in version history and an admin can put it back. */}
            <label className="tap-44 flex min-h-[40px] cursor-pointer items-center gap-2.5 text-[13px] text-foreground">
              <input
                type="checkbox"
                checked={printedTypo}
                onChange={(e) => setPrintedTypo(e.target.checked)}
                disabled={submitting}
                className="h-5 w-5 shrink-0 accent-brand-blue"
              />
              <span className="leading-snug">{TYPO_CHECKBOX_LABEL}</span>
            </label>
            {printedTypo ? (
              <label className="flex flex-col gap-1 text-[13px] font-medium text-warm-secondary">
                {TYPO_NOTE_LABEL}
                <input
                  value={typoNote}
                  maxLength={TYPO_NOTE_MAX}
                  onChange={(e) => setTypoNote(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. the paper printed 'teh' for 'the'"
                  className="min-h-[44px] rounded-[10px] bg-muted px-3 py-2 text-[16px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
                />
              </label>
            ) : null}
            {/* Owner, 25 Nov 2026 ("for checkers as well"): the options can be changed, added, removed and moved here
                too. They are sent only when they really changed. */}
            <OptionsEditor value={optionsDraft} onChange={setOptionsDraft} disabled={submitting} />
            {showBigEditWarning ? (
              <p role="status" className="text-[13px] leading-snug text-destructive">
                {BIG_EDIT_WARNING}
              </p>
            ) : null}
          </>
        );

        /** Split: the card itself is where you tap to choose where the second question starts. */
        const splitBody = (
          <div>
            <p className="mb-2 text-[13px] text-warm-secondary">Tap right before where the second question starts, then press Split here.</p>
            <p className="mb-2 rounded-[8px] bg-brand-subtle px-2.5 py-1.5 text-[13px] font-semibold text-foreground" data-testid="split-no-undo">
              A split cannot be undone. Check the preview before you press Split here.
            </p>
            <textarea
              readOnly
              value={bodyDraft}
              onClick={(e) => onSplitCaret(e.currentTarget)}
              onKeyUp={(e) => onSplitCaret(e.currentTarget)}
              onSelect={(e) => onSplitCaret(e.currentTarget)}
              rows={5}
              aria-label="Tap where the second question starts"
              className="w-full resize-none rounded-[8px] bg-muted p-3 text-[18px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          </div>
        );

        /** The question's own stored diagram, shown WITH the question's words (owner, 6 Nov 2026: "show the
         *  diagram with the question itself"; 26 Nov 2026: "alongside the question, not at the top"). It goes inside
         *  the part card: beside the words on a wide card, directly under them (before the options) on a phone. */
        const diagramsFailed = diagramsQuery.isError && diagramShown.length === 0;
        const hasDiagram = diagramShown.length > 0 || diagramsFailed;
        const diagramBlock = (
          <QuestionDiagrams items={diagramShown} failed={diagramsFailed} onEnlarge={(src, alt) => setLightbox({ src, alt })} />
        );

        /** The card: absent only when there are no words and nothing to type over (the alert above says what to do). */
        const partCard =
          blank && !lost && mode === 'check' ? null : (
            <PartCard
              mode={mode === 'fix' ? 'edit' : mode === 'split' ? 'split' : 'read'}
              body={bodyDraft}
              options={mode === 'fix' ? null : question.options}
              lostHeading={lost ? LOST_TEXT_HEADING : null}
              disabled={submitting}
              focused={focusId === question.id}
              onFocus={() => focusPart(question.id)}
              changesChip={changesChip}
              changesPanel={changesPanel}
              sureChip={sureChip}
              onBody={setBodyDraft}
              editorKey={editorKey}
              formulaRequest={formulaReq.pending ? formulaReq.n : 0}
              onFormulaHandled={() => setFormulaReq((r) => ({ ...r, pending: false }))}
              editFooter={editFooter}
              splitBody={splitBody}
              splitFooter={<SplitPreview body={bodyDraft} at={splitAt} />}
              diagram={hasDiagram ? diagramBlock : null}
            />
          );

        // Directly under the card. From md up, while the card is taller than the tile (a long
        // question in Fix it) the row stays pinned to the foot of the tile instead of
        // scrolling away, so a tool is never a scroll from the words. On a phone the tile is
        // small and a pinned row covered the end of a long question (audit, 26 Nov 2026), so
        // there it simply follows the card and every word can be read.
        const tools = (
          <div className="z-[1] mb-3 bg-card pb-1 pt-1 md:sticky md:bottom-0" data-testid="tools-dock">
            <ToolsToolbar
              active={mode === 'split' ? 'split' : mode === 'fix' ? fixTool : null}
              available={{ fix: true, split: splitOffered, formula: true, or: orOnly }}
              onPick={pickTool}
              busy={submitting}
            />
          </div>
        );

        /** The checked part: the editable card, its rules line above and the tools right under it. */
        const checkedPart = (
          <>
            {rulesLine}
            {/* With no card (no words to show) the diagram still sits where the words would be. */}
            {partCard ?? (hasDiagram ? <div className="mb-3">{diagramBlock}</div> : null)}
            {tools}
            {marksHint}
          </>
        );

        /** The whole left side, top to bottom. A part of a bigger question shows the whole question from its
         *  stem, every part in order, with the checked part as the one card in its natural place. */
        const leftContent =
          contextRows.length > 0 ? (
            <>
              {questionTop}
              {alerts}
              {instructionsBlock}
              <div data-testid="whole-question" role="group" aria-label="The whole question">
                {contextRows[0].isParent ? null : passageBlock}
                {contextRows.map((r, i) => (
                  <Fragment key={r.id}>
                    {r.current ? checkedPart : <ContextPart row={r} focused={r.id === focusId} onFocus={() => focusPart(r.id)} />}
                    {/* The passage sits under the stem, before the parts. */}
                    {i === 0 && r.isParent ? passageBlock : null}
                  </Fragment>
                ))}
              </div>
            </>
          ) : (
            <>
              {questionTop}
              {alerts}
              {checkedPart}
              {passageBlock}
              {instructionsBlock}
            </>
          );

        /* ------------------------------------------------ the printed side */

        const cropAlt = picturePlan && picturePlan.kind !== 'own' ? 'the printed whole question' : 'the printed question';
        const pageAlt = pagePlan ? `the whole printed page ${pagePlan.page}, as scanned` : 'the whole printed page';
        // One picture tile per part, in the same order as the typed words (see PartPictures).
        const tilesOn = Boolean(partPictures);
        const checkedPartId = partPictures?.find((p) => p.current)?.id ?? question.id;
        const partUrls: Record<string, string | null | undefined> = tilesOn ? { ...otherPartUrls, [checkedPartId]: cropShown } : {};
        const focusedUrl = tilesOn ? partUrls[focusId] : undefined;
        // The checked part has no clipping and no page matched: the whole paper is its only picture. Then the part
        // tiles and the whole-paper flip are ONE box, not two stacked boxes with the same title (owner, 13 Nov 2026:
        // "why double if no clipping found"). Parts that have a picture keep their tile; the ones without get one line.
        const oneBox = tilesOn && flipShown;
        const partHasShownPicture = (p: PartPicture) => Boolean(p.path) && partUrls[p.id] !== null;
        const shownParts = oneBox ? (partPictures ?? []).filter(partHasShownPicture) : [];
        const missingPartLabels = oneBox ? (partPictures ?? []).filter((p) => !partHasShownPicture(p)).map((p) => p.label) : [];
        // Scrolls the left words and the right picture to the same part. A picture arriving late moves the tiles, so it re-aims.
        const loadedTiles = Object.values(partUrls).filter(Boolean).length;
        const leftRevealKey = contextRows.length > 0 ? `${question.id}|${focusId}` : '';
        const rightRevealKey = tilesOn ? `${question.id}|${focusId}|${loadedTiles}` : '';
        const FOCUSED_SELECTOR = '[data-focused="true"]';
        const cropVisible = tilesOn || !picturePlanKey || (viewPath !== '' && cropShown !== null);
        const pageToggle = Boolean(pagePlan && viewPath !== '' && hasCrop);
        const pageViewerOn = Boolean(pagePlan && pageOpen && pageShown !== null);
        // The page was asked for (a tap) but its picture could not be loaded, for
        // example because it is not in storage yet. Say so, so the button never
        // looks dead.
        const pageUnavailable = Boolean(pagePlan && showPage && pageOpen && pageShown === null);
        // A crop with no verified page: the whole paper is one tap away instead of nowhere. The same
        // goes for a question whose page is verified but whose picture is not in storage: the page
        // button used to lead to a one-line note and nothing else, while the paper's other pages
        // could be read (tracker of 2 Nov, "click to view full page not working").
        // And once the question's own page is open, the other pages are one tap away too: the page alone had no
        // previous or next (audit, 26 Nov 2026).
        const paperToggle = Boolean(!flipShown && ((hasCrop && (!pageToggle || pageUnavailable)) || pageViewerOn));
        const paperOpen = paperToggle && showPaper;
        const pageTileOn = pageViewerOn || flipShown || paperOpen;
        const PAGE_UNAVAILABLE = 'The whole page is not stored yet. The photo above is still right; you can open the whole paper instead.';
        const cropLabel = picturePlan && picturePlan.kind !== 'own' && cropShown ? 'Photo of the printed whole question' : 'Photo of the printed paper';

        const enlargeCrop = tilesOn
          ? focusedUrl
            ? () => setLightbox({ src: focusedUrl, alt: 'the printed question' })
            : undefined
          : cropShown
            ? () => setLightbox({ src: cropShown, alt: cropAlt })
            : undefined;
        const enlargeButtonClass =
          'tap-44 rounded-full bg-surface-raised px-3 py-1 text-[12px] font-semibold text-foreground transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

        const partsBody = partPictures && !oneBox ? (
          <PartPictures
            parts={partPictures}
            urls={partUrls}
            focusId={focusId}
            onFocus={focusPart}
            onEnlarge={(src, alt) => setLightbox({ src, alt })}
            onCurrentFailed={() => setPictureFailed(picturePlanKey)}
          />
        ) : null;

        /** The crop. `fit` (tablet and up) fits it to the tile; otherwise it is its natural size and the tile scrolls. */
        const cropBody = (fit: boolean) =>
          !picturePlanKey ? (
            <div className={cn('animate-pulse rounded-[8px] bg-muted', fit ? 'min-h-0 flex-1' : 'h-40 shrink-0')} role="status" aria-label="Loading the picture" />
          ) : (
            <>
              {picturePlan?.mayMissParts && cropShown ? (
                <p className="shrink-0 text-[13px] leading-snug text-warm-secondary">{PICTURE_MAY_MISS_PARTS}</p>
              ) : null}
              {cropShown === undefined ? (
                <div className={cn('animate-pulse rounded-[8px] bg-muted', fit ? 'min-h-0 flex-1' : 'h-40 shrink-0')} aria-label="Loading the picture" />
              ) : cropShown ? (
                // Natural size, never stretched past it: a small crop blown up
                // to the panel width turned into a few giant blurry words.
                <button
                  type="button"
                  onClick={enlargeCrop}
                  aria-label="Enlarge the printed question"
                  data-testid="enlarge-crop"
                  className={cn(
                    'group relative flex cursor-zoom-in justify-center self-center rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    fit ? 'min-h-0 flex-1 items-center overflow-hidden' : 'shrink-0',
                  )}
                >
                  <img
                    key={cropShown}
                    src={cropShown}
                    alt={cropAlt}
                    onError={() => setPictureFailed(picturePlanKey)}
                    className={cn('block', fit ? 'max-h-full max-w-full object-contain' : 'mx-auto h-auto max-w-full shrink-0')}
                  />
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-surface-raised text-foreground shadow-sm"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </span>
                </button>
              ) : null}
            </>
          );

        const pageToggleButton = (className: string) => (
          <button
            type="button"
            aria-expanded={showPage}
            data-enter-passes="true"
            onClick={() => setShowPage((v) => !v)}
            className={cn(
              'tap-44 rounded-full bg-brand-subtle px-4 py-2 text-[13px] font-semibold text-foreground transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              className,
            )}
          >
            {showPage ? 'Hide the whole page' : 'See the whole page'}
          </button>
        );

        const paperToggleButton = (className: string) => (
          <button
            type="button"
            aria-expanded={showPaper}
            data-enter-passes="true"
            data-testid="paper-toggle"
            onClick={() => setShowPaper((v) => !v)}
            className={cn(
              'tap-44 rounded-full bg-brand-subtle px-4 py-2 text-[13px] font-semibold text-foreground transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              className,
            )}
          >
            {showPaper ? 'Hide the whole paper' : 'See the whole paper'}
          </button>
        );

        /** The whole verified page. */
        const pageBody = (fit: boolean) =>
          pageShown === undefined || (pageShown && pageTurnPending) ? (
            <div className={cn('animate-pulse rounded-[10px] bg-muted', fit ? 'min-h-0 flex-1' : 'h-72')} aria-label="Loading the printed page" />
          ) : pageShown && pagePlan ? (
            <PageImageViewer
              src={pageShown}
              alt={pageAlt}
              note={pagePlan.note}
              source={question.source}
              fill={fit}
              rotation={pageRotation}
              onEnlarge={() => setLightbox({ src: pageShown, alt: pageAlt, rotation: pageRotation })}
              onError={() => setPageFailed(pagePlanKey)}
            />
          ) : null;

        // No crop and no page matched this question, or both failed to load:
        // show the whole paper as a page-flip, never a dead end. When the page was looked for and not found
        // (owner, 26 Nov 2026) the flip opens at page 1 and says so plainly.
        const flipBody = (
          <PaperPageFlip
            paperId={question.paper_id}
            loadPages={loadPagesCached}
            initialPages={qc.getQueryData<PaperPage[]>(pagesCacheKey(question.paper_id))}
            pictureUrl={api.pictureUrl}
            questionPage={flipStartPage(question.source)}
            {...(pageNotFound(question.source) ? { title: PAGE_NOT_FOUND_TITLE } : {})}
          />
        );
        // The one box (see oneBox): a quiet line for the parts without a picture, the whole paper to flip through, and
        // the pictures the other parts do have under it.
        const oneBoxBody = oneBox ? (
          <div className="flex min-w-0 flex-col gap-3" data-testid="one-photo-box">
            {missingPartLabels.length > 0 ? (
              <p className="text-[13px] leading-snug text-warm-secondary" data-testid="no-part-pictures-note">
                {noPictureSummary(missingPartLabels)}
              </p>
            ) : null}
            {flipBody}
            {shownParts.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-[12px] font-semibold text-warm-secondary">Printed pictures of the other parts</p>
                <PartPictures
                  parts={shownParts}
                  urls={partUrls}
                  focusId={focusId}
                  onFocus={focusPart}
                  onEnlarge={(src, alt) => setLightbox({ src, alt })}
                />
              </div>
            ) : null}
          </div>
        ) : null;
        // The same flip, opened by the verifier: it must not say "no page matched".
        const paperBody = (
          <PaperPageFlip
            paperId={question.paper_id}
            loadPages={loadPagesCached}
            initialPages={qc.getQueryData<PaperPage[]>(pagesCacheKey(question.paper_id))}
            pictureUrl={api.pictureUrl}
            questionPage={flipStartPage(question.source)}
            title="The whole paper"
          />
        );

        /* --------------------------------------------- tablet and up: the grid */
        if (wide) {
          return (
            <div className="flex h-full min-h-0 min-w-0 flex-col gap-3">
              {stripInfo ? <PaperStrip info={stripInfo} /> : null}
              <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3" data-testid="bento-grid">
                {/* Left: what the computer typed, with its details in plain sight. */}
                <div className="flex min-h-0 min-w-0 flex-col gap-3" data-testid="bento-left">
                  <TypedFrame tile tabbed={false} chip={false} panelClass="flex min-h-0 flex-1">
                    <FadeScroll revealKey={leftRevealKey} revealSelector={FOCUSED_SELECTOR}>
                      {leftContent}
                    </FadeScroll>
                  </TypedFrame>
                  {guidance ? (
                    <BentoTile data-testid="flags-tile" className="max-h-[24%] shrink-0 overflow-y-auto px-3 py-2">
                      {guidance}
                    </BentoTile>
                  ) : null}
                </div>

                {/* Right: the photo of the printed paper, in its own strong frame. */}
                <div className="flex min-h-0 min-w-0 flex-col gap-3" data-testid="bento-right">
                  {cropVisible && !oneBox ? (
                    <PrintedFrame
                      tile
                      tabbed={false}
                      tourId="picture"
                      label={cropLabel}
                      title={pictureHeading(cropShown ? picturePlan : null)}
                      panelClass={cn('flex min-h-0', pageTileOn ? 'flex-[2_1_0%]' : 'flex-1')}
                      headerExtra={
                        enlargeCrop ? (
                          <button type="button" onClick={enlargeCrop} className={enlargeButtonClass}>
                            Enlarge
                          </button>
                        ) : null
                      }
                    >
                      {tilesOn ? (
                        <FadeScroll revealKey={rightRevealKey} revealSelector={FOCUSED_SELECTOR}>
                          {partsBody}
                        </FadeScroll>
                      ) : (
                        cropBody(true)
                      )}
                    </PrintedFrame>
                  ) : null}

                  {/* The whole verified page: behind a tap when there is a crop,
                      straight away when the page is the only picture. */}
                  {pageToggle && !pageViewerOn ? (
                    <div
                      data-testid="page-strip"
                      className="flex shrink-0 items-center gap-2 rounded-[20px] border-2 border-brand bg-brand-subtle px-3 py-1.5 shadow-card-bone md:rounded-[18px]"
                    >
                      <span role={pageUnavailable ? 'status' : undefined} className="text-[12px] font-bold text-foreground">
                        {pageUnavailable ? PAGE_UNAVAILABLE : 'The whole page'}
                      </span>
                      {pageToggleButton('ml-auto shrink-0 bg-surface-raised')}
                    </div>
                  ) : null}
                  {paperToggle && !paperOpen && !pageViewerOn ? (
                    <div
                      data-testid="paper-strip"
                      className="flex shrink-0 items-center gap-2 rounded-[20px] border-2 border-brand bg-brand-subtle px-3 py-1.5 shadow-card-bone md:rounded-[18px]"
                    >
                      <span className="text-[12px] font-bold text-foreground">The whole paper</span>
                      {paperToggleButton('ml-auto shrink-0 bg-surface-raised')}
                    </div>
                  ) : null}
                  {pageTileOn ? (
                    <PrintedFrame
                      tile
                      tabbed={false}
                      id="verify-panel-page"
                      tourId={cropVisible && !oneBox ? undefined : 'picture'}
                      label={paperOpen ? 'The whole paper' : pageViewerOn ? PAGE_HEADING : 'Photo of the printed paper'}
                      title={paperOpen ? 'The whole paper' : pageViewerOn ? PAGE_HEADING : pictureHeading(null)}
                      panelClass={cn('flex min-h-0', oneBox ? 'flex-1' : 'flex-[3_1_0%]')}
                      headerExtra={
                        paperOpen
                          ? paperToggleButton('bg-surface-raised px-3 py-1 text-[12px]')
                          : pageViewerOn && paperToggle
                            ? (
                              <span className="flex flex-wrap justify-end gap-1.5">
                                {paperToggleButton('bg-surface-raised px-3 py-1 text-[12px]')}
                                {pageToggle ? pageToggleButton('bg-surface-raised px-3 py-1 text-[12px]') : null}
                              </span>
                            )
                            : pageToggle
                            ? pageToggleButton('bg-surface-raised px-3 py-1 text-[12px]')
                            : paperToggle
                              ? paperToggleButton('bg-surface-raised px-3 py-1 text-[12px]')
                              : oneBox && enlargeCrop
                                ? (
                                  <button type="button" onClick={enlargeCrop} className={enlargeButtonClass}>
                                    Enlarge
                                  </button>
                                )
                                : null
                      }
                    >
                      {paperOpen ? (
                        <FadeScroll>{paperBody}</FadeScroll>
                      ) : pageViewerOn ? (
                        pageBody(true)
                      ) : oneBox ? (
                        <FadeScroll revealKey={rightRevealKey} revealSelector={FOCUSED_SELECTOR}>
                          {oneBoxBody}
                        </FadeScroll>
                      ) : (
                        <FadeScroll>{flipBody}</FadeScroll>
                      )}
                    </PrintedFrame>
                  ) : null}
                  {!cropVisible && !pageTileOn && !(pageToggle && !pageViewerOn) ? (
                    <PrintedFrame tile tabbed={false} tourId="picture" panelClass="flex min-h-0 flex-1">
                      <div className="min-h-0 flex-1 animate-pulse rounded-[8px] bg-muted" aria-label="Loading the picture" />
                    </PrintedFrame>
                  ) : null}
                </div>
              </div>
            </div>
          );
        }

        /* --------------------------------------- phone: Question | Page | Fix */
        // The full "How to check" stays at the foot; its first tip is one short line above the words, where it is seen.
        const tipLine = guidance ? (
          canCompare && laneSummary && (laneSummary.blocks.length > 0 || laneSummary.unmapped.length > 0) ? (
            <CheckTipLine summary={laneSummary} targetId="check-guidance-phone" />
          ) : whatToCheckLine.line ? (
            <CheckTipLine line={whatToCheckLine.line} targetId="check-guidance-phone" />
          ) : null
        ) : null;
        const typedPane = (
          <TypedFrame tile chip={false} panelClass="flex min-h-0 flex-1">
            <FadeScroll revealKey={leftRevealKey} revealSelector={FOCUSED_SELECTOR}>
              {tipLine}
              {leftContent}
              {guidance ? (
                <div className="mt-3" id="check-guidance-phone">
                  {guidance}
                </div>
              ) : null}
            </FadeScroll>
          </TypedFrame>
        );
        const printedPane = (
          <PrintedFrame
            tile
            tourId="picture"
            label={cropVisible ? cropLabel : 'Photo of the printed paper'}
            title={pictureHeading(cropShown ? picturePlan : null)}
            panelClass="flex min-h-0 flex-1"
          >
            <FadeScroll
              innerClassName="flex flex-col gap-2.5"
              revealKey={panel === 'printed' ? rightRevealKey : ''}
              revealSelector={FOCUSED_SELECTOR}
            >
              {tilesOn ? partsBody : cropVisible ? cropBody(false) : null}
              {pageToggle ? pageToggleButton('self-start') : null}
              {paperToggle ? paperToggleButton('self-start') : null}
              {pageUnavailable ? (
                <p role="status" className="text-[13px] font-semibold text-warm-secondary">
                  {PAGE_UNAVAILABLE}
                </p>
              ) : null}
              {pageViewerOn && !paperOpen ? (
                <div className="flex min-w-0 flex-col">
                  <p className="mb-1 text-[12px] font-semibold text-warm-secondary">{PAGE_HEADING}</p>
                  {pageBody(false)}
                </div>
              ) : null}
              {flipShown ? (
                <div className="flex min-w-0 flex-col">
                  <p className="mb-1 text-[12px] font-semibold text-warm-secondary">{pictureHeading(null)}</p>
                  {oneBox ? oneBoxBody : flipBody}
                </div>
              ) : null}
              {paperOpen ? <div className="flex min-w-0 flex-col">{paperBody}</div> : null}
              {!cropVisible && !pageViewerOn && !flipShown ? (
                <div className="h-40 animate-pulse rounded-[8px] bg-muted" aria-label="Loading the picture" />
              ) : null}
            </FadeScroll>
          </PrintedFrame>
        );
        return (
          <div className="flex h-full min-h-0 min-w-0 flex-col gap-2">
            {stripInfo ? <PaperStrip info={stripInfo} /> : null}
            <PanelTabs value={panel} onChange={setPanel} tabs={VERIFY_TABS} className="mb-0 md:hidden" />
            <TilePager
              value={panel}
              onChange={setPanel}
              order={['typed', 'printed']}
              panes={{ typed: typedPane, printed: printedPane }}
              reducedMotion={reducedMotion || tourOpen}
            />
          </div>
        );
      })()
    : null;

  return (
    <div data-testid="verify-screen" className="flex min-h-0 flex-1 flex-col gap-2 md:gap-3">
      {topTile}

      <div aria-live="polite" className="contents">
        {/* With a question open the error sits beside the buttons (the action
            bar below); this one is for the screens that have no buttons. */}
        {error && !question ? (
          <div role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-destructive">
            {error}
          </div>
        ) : null}
      </div>

      {lostWords !== null ? (
        <div role="note" className="shrink-0 rounded-[14px] bg-destructive/10 p-3" data-testid="kept-words">
          <p className="text-[14px] font-semibold text-foreground">{KEPT_WORDS_TITLE}</p>
          <p className="mt-0.5 text-[13px] leading-snug text-warm-secondary">{KEPT_WORDS_NOTE}</p>
          <textarea
            readOnly
            value={lostWords}
            rows={4}
            aria-label="What you typed"
            className="mt-2 max-h-[30vh] w-full rounded-[8px] bg-card p-3 text-[16px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <div className="mt-2">
            <ActionButton tone="muted" onClick={() => setLostWords(null)}>
              Done, hide this
            </ActionButton>
          </div>
        </div>
      ) : null}

      {question && reopenedId === question.id ? (
        <div role="note" data-testid="reopened-note" className="shrink-0 rounded-[14px] bg-brand-subtle px-3 py-2 text-[14px] font-semibold text-foreground">
          Question reopened. Change what is wrong, or press Looks right to save it again. If you go back without saving, it stays open for checking.
        </div>
      ) : null}

      {/* The tiles take everything between the top tile and the action bar. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-y-auto">
        {questionGate === 'loading' ? (
          <CheckerSkeleton />
        ) : nextFailed || (nextIsError && !showIncoming) ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            {nextProblem === 'paper_gone' ? (
              <>
                <p className="text-lg font-semibold text-foreground">{PAPER_GONE_TITLE}</p>
                <p className="max-w-[40ch] text-[14px] text-warm-secondary">{PAPER_GONE_NOTE}</p>
                <ActionButton tone="mint" onClick={onList ?? onExit}>
                  Back to my papers
                </ActionButton>
              </>
            ) : (
              <>
                <p className="text-lg font-semibold text-foreground">{LOAD_FAILED_TITLE}</p>
                {nextProblem === 'no_access' ? (
                  <>
                    <p className="max-w-[40ch] text-[14px] text-warm-secondary">Your sign-in no longer lets you check papers. Sign in again, or ask an admin or the HOD.</p>
                    <a href="/auth" className="tap-44 inline-flex items-center rounded-full bg-brand px-5 text-[15px] font-bold text-brand-foreground">
                      Sign in again
                    </a>
                  </>
                ) : (
                  <>
                    <p className="text-[14px] text-warm-secondary">{LOAD_FAILED_NOTE}</p>
                    <ActionButton tone="mint" onClick={nextFailed ? retryNext : () => void questionQuery.refetch()}>
                      Try again
                    </ActionButton>
                  </>
                )}
              </>
            )}
          </div>
        ) : showIncoming ? (
          // The next question's card, up before its words: the picture is warm.
          <div key={cardId(null, incoming?.id ?? null)} className={cn('min-h-0', enterClass)}>
            <IncomingCard pictureUrl={incoming?.pictureUrl ?? null} />
          </div>
        ) : !question && !includeSkipped && !paperRow && paperGate === 'loading' && !skippedLeft.show ? (
          // The list that says how many are skipped has not arrived. Do not
          // say "Paper finished" until it has.
          <CheckerSkeleton />
        ) : !question && !includeSkipped && !paperRow && paperGate === 'error' && !skippedLeft.show ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center" role="alert">
            <p className="text-lg font-semibold text-foreground">Could not load your papers</p>
            <p className="text-[14px] text-warm-secondary">{LOAD_FAILED_NOTE}</p>
            <ActionButton tone="mint" onClick={() => void papersQuery.refetch()}>
              Try again
            </ActionButton>
          </div>
        ) : !question && skippedLeft.show ? (
          // Only skipped questions are left. They stay on this paper for
          // later; the verifier can go to other papers or go through them now.
          <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="only-skipped-left">
            <p className="text-balance text-xl font-bold text-foreground">Done for now</p>
            <p className="max-w-md text-pretty text-[14px] text-warm-secondary">
              {skippedLeft.count !== null ? skippedNote(skippedLeft.count) : SKIPPED_SOME_NOTE}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <ActionButton tone="mint" onClick={onList ?? onExit}>
                Back to my papers
              </ActionButton>
              <ActionButton
                tone="muted"
                onClick={() => {
                  setIncludeSkipped(true);
                }}
              >
                Go through skipped ones now
              </ActionButton>
              {undoButton}
            </div>
          </div>
        ) : !question && (paperRow?.held_back ?? 0) > 0 ? (
          // Nothing can be served right now, but questions are only WAITING (the paper is on hold, or a picture is missing):
          // that is not "Paper finished" (audit CK-01, 27 Nov 2026). They come back by themselves.
          <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="paper-waiting">
            <p className="text-balance text-xl font-bold text-foreground">Nothing to check here for now</p>
            <p className="max-w-md text-pretty text-[14px] text-warm-secondary">{heldBackNote(paperRow?.held_back ?? 0)}</p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <ActionButton tone="mint" onClick={onList ?? onExit}>
                Back to my papers
              </ActionButton>
              {undoButton}
            </div>
          </div>
        ) : !question ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="paper-finished">
            <p className="text-balance text-xl font-bold text-foreground">Paper finished</p>
            <p className="max-w-md text-pretty text-[14px] text-warm-secondary">
              You have been through every question you can settle on {currentPaperLabel}. Anything you sent to the HOD stays with them.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <ActionButton tone="mint" onClick={onList ?? onExit}>
                Back to my papers
              </ActionButton>
              {undoButton}
            </div>
          </div>
        ) : (
          // Tablet and up: what the computer typed on the left, the photo of the
          // printed paper on the right, in a strongly framed box so they cannot
          // be mixed up. Phone: three tiles, Question, Page and Fix, both
          // always on the same question.
          <div key={cardId(question, null)} className={cn('min-h-0', enterClass)} data-testid="question-card">
            {card}
          </div>
        )}
      </div>

      {/* The message after an answer ("Marked as right.") floats just ABOVE the buttons, not over the phone's
          Question and Page tabs, where it swallowed taps (audit, 26 Nov 2026). It lets taps through to whatever is
          under it (pointer-events-none), except its own close button, and never pushes the question about. */}
      <div className="relative shrink-0">
        <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-full z-40 mb-2 flex justify-center px-1">
          {notice ? (
            <div
              role="status"
              data-testid="checker-notice"
              className={cn(
                'flex w-[min(100%,28rem)] items-start gap-1 rounded-2xl py-1.5 pl-4 pr-1.5 text-[14px] font-semibold text-foreground shadow-popover overlay-enter-menu',
                notice.tone === 'ok' ? 'bg-mint' : 'bg-brand-subtle',
              )}
            >
              <p className="min-w-0 flex-1 text-pretty py-1.5">
                {notice.text}
                {/* A screen reader also hears where the checker now is, in the same message. */}
                {notice.tone === 'ok' && nowUpLine ? <span className="sr-only"> {nowUpLine}</span> : null}
              </p>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Close this message"
                data-testid="checker-notice-close"
                className="tap-44 pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-warm-secondary transition-transform duration-150 active:scale-press-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
        {actionBar}
        {incomingBar}
      </div>

      {tourOpen && question ? (
        <CheckerWalkthrough
          onShowTarget={(target) => {
            // On a phone only one tile shows at a time: bring up the tile a step is about.
            if (target === 'picture') setPanel('printed');
            else if (target === 'question' || target === 'tools' || target === 'changes') setPanel('typed');
          }}
          onClose={closeTour}
          onPractice={() => {
            closeTour();
            navigate(CHECKER_PRACTICE_PATH);
          }}
        />
      ) : null}

      {lightbox ? <ImageLightbox src={lightbox.src} alt={lightbox.alt} rotation={lightbox.rotation} onClose={() => setLightbox(null)} /> : null}

      {confirmCancel && question ? (
        <Modal onClose={() => setConfirmCancel(false)} labelledBy="checker-cancel-title">
          <h2 id="checker-cancel-title" className="mb-2 text-[16px] font-bold text-foreground">
            Throw away your changes?
          </h2>
          <p className="mb-3 text-[14px] text-warm-secondary">What you changed on this question will be lost. The question stays as it was.</p>
          <div className="flex flex-wrap gap-2" data-testid="cancel-confirm">
            <ActionButton tone="mint" onClick={() => setConfirmCancel(false)}>
              Keep editing
            </ActionButton>
            <ActionButton
              tone="muted"
              onClick={() => {
                setConfirmCancel(false);
                cancelEdit();
              }}
            >
              Yes, throw them away
            </ActionButton>
          </div>
        </Modal>
      ) : null}

      {guard ? (
        <Modal onClose={() => setGuard(null)} labelledBy="checker-guard-title">
          <h2 id="checker-guard-title" className="mb-2 text-[16px] font-bold text-foreground">
            {guard.title}
          </h2>
          <p className="mb-3 text-[14px] text-warm-secondary">{guard.body}</p>
          <div className="flex flex-wrap gap-2" data-testid="guard-confirm">
            <ActionButton tone="mint" onClick={() => setGuard(null)}>
              {guard.stay}
            </ActionButton>
            <ActionButton
              tone="muted"
              onClick={() => {
                const go = guard.run;
                setGuard(null);
                go();
              }}
            >
              {guard.leave}
            </ActionButton>
          </div>
        </Modal>
      ) : null}

      {helpOpen && question ? (
        <Modal onClose={closeHelp} labelledBy="checker-help-title">
          <h2 id="checker-help-title" className="mb-2 text-[16px] font-bold text-foreground">
            What should the HOD look at?
          </h2>
          <p className="mb-3 text-[13px] text-warm-secondary">
            Your HOD will look at this question. The rest of your paper carries on, so you can go straight to the next one.
          </p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {HELP_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={helpReason === r}
                onClick={() => setHelpReason(r)}
                className={cn(
                  'tap-44 rounded-full px-3 py-1.5 text-[13px] font-semibold transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  helpReason === r ? 'bg-brand text-brand-foreground' : 'bg-muted text-warm-secondary',
                )}
              >
                {r}
              </button>
            ))}
          </div>
          <textarea
            // On a touch screen the keyboard would open at once and hide the quick reasons above, so no auto-focus there.
            autoFocus={!coarsePointer()}
            value={helpReason}
            onChange={(e) => setHelpReason(e.target.value)}
            // The server refuses a longer reason for good (audit CK-14, 27 Nov 2026), so the box stops at the limit.
            maxLength={HELP_REASON_MAX}
            placeholder="Or say it in your own words"
            rows={3}
            aria-label="What can't you fix"
            className="w-full rounded-xl bg-muted p-3 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          {helpReason.length >= HELP_REASON_MAX - 50 ? (
            <p className="mt-1 text-right text-[12px] tabular-nums text-warm-meta" data-testid="help-reason-count">
              {helpReason.length} of {HELP_REASON_MAX} letters
            </p>
          ) : null}
          {error ? <p className="mt-2 text-[13px] text-destructive">{error}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <ActionButton tone="brand" onClick={() => doAskForHelp(helpReason)} disabled={submitting}>
              {submitting ? 'Sending...' : 'Send to the HOD'}
            </ActionButton>
            <ActionButton tone="muted" onClick={closeHelp} disabled={submitting}>
              Cancel
            </ActionButton>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-[13px] text-warm-secondary">
              Is it so wrong that the computer should read it again? Say what is wrong above, then press this. Your HOD decides
              first, so nothing is sent to the computer until they agree.
            </p>
            <ActionButton tone="muted" onClick={() => doAskForAiRedo(helpReason)} disabled={submitting}>
              Send back to the computer
            </ActionButton>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
