import { refreshHod } from '@/lib/hod-refresh';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MathText } from '@/components/papers/math-text';
import { OptionList } from '@/components/checker/OptionList';
import { BackLink, EmptyNote, ListSearch, ListSkeleton, LoadError, Notice, QuestionPicture, ago, deskLink, quietButton } from '@/components/hod/HodShared';
import { HodQuestionDiagrams, useHodDiagrams } from '@/components/hod/HodQuestionDiagrams';
import { QuestionFixForm } from '@/components/hod/QuestionFixForm';
import { ListStep, OwnStep, RouteTrail } from '@/components/hod/RouteTrail';
import { ReasonBox, UndoStrip, useUndoWindow } from '@/components/hod/HodReason';
import { SendPaperToAi } from '@/components/hod/SendPaperToAi';
import { actionToneClass } from '@/lib/checker-button-styles';
import { withoutShownFigureFlag } from '@/lib/checker-diagrams';
import { adminFlagLines } from '@/lib/paper-edit';
import type { RawOption } from '@/lib/checker-options';
import { countNoun } from '@/lib/count-noun';
import type { HodApi } from '@/lib/hod-api';
import {
  canSendBack,
  errorWords,
  trailByPaper,
  waitingOn,
  whyItNeedsYou,
  type HodNeedsQuestion,
  type HodNeedsYouPaper,
  matchesSearch,
} from '@/lib/hod-publish';
import { canSendToAi, reasonProblem, sendFailureWords, sentLine } from '@/lib/hod-send-to-ai';
import { cn } from '@/lib/utils';
import { loadGate } from '@/lib/verifier-papers';
import { NEEDS_SORTS, nextNeedsPaper, questionHasContent, sortNeedsPapers, type NeedsSort } from '@/lib/hod-desk';

/* "Needs you": the questions only an HOD can settle, grouped by paper. The list
   shows each paper with how many are waiting and where it is on the route. Open a
   paper to see its questions one by one, each with the printed picture (or the
   whole paper when no page matched) and four ways to settle it: Pass, Fix, Send
   back to students, Leave out. After each one the card folds into a line with
   Undo, which puts the question back in the list. Undo is honest about what it
   can do: it is not offered after a send back (the question is with the students
   then) or after a pass on a paper that is already live (the server refuses it),
   and after a Fix it says the word changes stay. On a live paper a pass puts the
   question on the site at once, so it asks first, and Leave out is not offered
   (the server only lets a live paper's question be passed). The question text is
   shown as stored and sent only when changed, exactly as typed. */

export const NEEDS_YOU_KEY = (scope: string) => ['hod', scope, 'needs-you'] as const;
export const NEEDS_YOU_QUESTIONS_KEY = (scope: string, paperId: string) => ['hod', scope, 'needs-you', paperId] as const;
export const TRAIL_KEY = (scope: string) => ['hod', scope, 'trail'] as const;

type Panel = null | 'fix' | 'back' | 'aside' | 'golive' | 'toai';

/** What Undo can do for a settled question: put it back, put it back but keep the new words, or nothing. */
export type UndoKind = 'reopen' | 'reopen-words-stay' | 'none-with-students' | 'none-live';

interface Settled {
  q: HodNeedsQuestion;
  what: string;
  undo: UndoKind;
}

/** The plain line under a settled question when Undo is limited or not offered. */
export function undoNote(kind: UndoKind): string | null {
  switch (kind) {
    case 'reopen-words-stay':
      return 'Undo puts it back in the list, but your word changes stay. Fix them again if needed.';
    case 'none-with-students':
      return 'It is with the students now, so there is nothing to undo here.';
    case 'none-live':
      return 'It is on the site now. A question on a live paper cannot be put back from here.';
    default:
      return null;
  }
}

/** The fix was saved but the pass that followed it was not (fix then pass is two calls). */
export class WordsSavedNotPassed extends Error {
  original: unknown;
  constructor(original: unknown) {
    super('words saved, pass failed');
    this.original = original;
  }
}

function labelOf(q: Pick<HodNeedsQuestion, 'display_number' | 'number_path'>): string {
  return q.display_number ?? q.number_path ?? '?';
}

function QuestionCard({
  q,
  api,
  paperLive,
  onSettled,
  onChanged,
  onAiChanged,
}: {
  q: HodNeedsQuestion;
  api: HodApi;
  /** The paper is already on the site (approved). */
  paperLive: boolean;
  onSettled: (what: string, undo: UndoKind) => void;
  onChanged: () => void;
  /** After a send to the AI or taking it back: re-read the lists and the number on the Send to AI tab. */
  onAiChanged: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // Send to AI (27 Nov 2026): a required reason, then a few seconds in which the send can be taken back for real.
  const [aiReason, setAiReason] = useState('');
  const [undoingSend, setUndoingSend] = useState(false);
  const sendUndo = useUndoWindow();
  // The button that was pressed leaves the screen when a panel opens or closes. Put the keyboard where the work goes on
  // (the first box of the panel, or the button that opened it), not at the top of the page.
  const cardRef = useRef<HTMLLIElement | null>(null);
  const seen = useRef<{ panel: Panel; busy: boolean }>({ panel: null, busy: false });
  useEffect(() => {
    const was = seen.current;
    const card = cardRef.current;
    if (busy) {
      seen.current = { ...was, busy };
      return;
    }
    seen.current = { panel, busy };
    if (panel !== was.panel) {
      const next = panel === null ? `[data-opens="${was.panel}"]` : panel === 'golive' ? '[data-cancel]' : 'textarea, input';
      (card?.querySelector<HTMLElement>(next) ?? card)?.focus();
    } else if (was.busy && document.activeElement === document.body) {
      card?.focus({ preventScroll: true });
    }
  }, [panel, busy]);
  const label = labelOf(q);
  // The stored diagram of this question (owner, 13 Nov 2026: "diagram still missing"). Once one is on screen the
  // "figure missing" tip is no longer true, so it is left out, as on the checker's screen.
  const diagrams = useHodDiagrams(api, q.id);
  const why = adminFlagLines(withoutShownFigureFlag(q.flag_reasons, diagrams.length > 0), null);
  // On a paper that is already live, a pass copies this question onto the site straight away (the late pass), and
  // the server refuses Set aside and reopen there. A question that is itself already live is not copied again.
  const goesLiveOnPass = paperLive && !q.live_bank_question_id;
  const passUndo: UndoKind = paperLive ? 'none-live' : 'reopen';

  async function run(action: () => Promise<unknown>, done?: string, undo: UndoKind = 'reopen') {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (done) onSettled(done, undo);
    } catch (err) {
      if (err instanceof WordsSavedNotPassed) {
        // Fix then pass: the words went in, the pass did not. The card still holds the old version number, so pressing
        // Save again would fail with "someone else saved this first". Say what happened and let the card reload.
        setPanel(null);
        setError(`Your words are saved. The question is not passed yet: ${errorWords(err.original)} Press Pass when it reads right.`);
      } else {
        setError(errorWords(err));
      }
      // A refusal often means the card is out of date.
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setPanel(null);
    setError(null);
    setNote('');
    setAiReason('');
  }

  // The HOD sends this one question to the AI re-read queue. The card stays in the list, marked "needs AI review".
  async function sendToAi() {
    setBusy(true);
    setError(null);
    try {
      await api.sendToAi(q.id, aiReason);
      toast.success(sentLine(label));
      setPanel(null);
      setAiReason('');
      sendUndo.start();
      onAiChanged();
    } catch (err) {
      setError(sendFailureWords(err));
      onAiChanged();
    } finally {
      setBusy(false);
    }
  }

  async function takeBackSend() {
    setUndoingSend(true);
    try {
      await api.undoSendToAi(q.id);
      toast.success(`Question ${label} is back with you.`);
      sendUndo.stop();
      onAiChanged();
    } catch (err) {
      toast.error(sendFailureWords(err));
      sendUndo.stop();
    } finally {
      setUndoingSend(false);
    }
  }

  // A student's "send back to the AI": yes marks it "needs AI review" (the reason stays), no keeps it with the HOD as an
  // ordinary help request. The card stays in the list either way, so there is no Undo line (that would reopen it).
  function decideAiRedo(approve: boolean) {
    void run(async () => {
      await api.aiRedoDecide(q.id, approve, '');
      toast.success(
        approve
          ? `Question ${label} is marked: needs AI review.`
          : `Question ${label} stays with you as an ordinary help request.`,
      );
      onAiChanged();
    });
  }

  const chips = [
    q.display_number ? `Question ${q.display_number}` : null,
    q.marks != null ? `${q.marks} ${q.marks === 1 ? 'mark' : 'marks'}` : null,
    q.page ? `Page ${q.page}` : null,
    q.ai_redo_state === 'requested'
      ? 'A student asks for the AI to redo it'
      : q.ai_redo_state === 'approved'
        ? 'Needs AI review'
        : q.ai_redo_state === 'redone'
          ? 'Redone by the AI'
          : q.review_bucket === 'escalated'
            ? 'Sent up by a student'
            : 'The computer could not settle it',
  ].filter((x): x is string => Boolean(x));

  return (
    <li
      ref={cardRef}
      tabIndex={-1}
      className="rounded-[18px] bg-muted shadow-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-focus"
      data-testid="needs-question"
      id={`q-${q.id}`}
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[15px] font-bold text-foreground">Question {label}</p>
        {q.escalated_at ? <p className="text-[12px] text-warm-meta">Sent {ago(q.escalated_at)}</p> : null}
      </div>
      <p className="mb-3 rounded-xl bg-brand-subtle px-3 py-2 text-[14px] text-foreground" data-testid="why-needs-you">
        {whyItNeedsYou(q)}
      </p>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="min-w-0">
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="About this question">
            {chips.map((c) => (
              <li key={c} className="rounded-full bg-card px-3 py-1 text-[12px] font-semibold text-warm-secondary">
                {c}
              </li>
            ))}
          </ul>
          {q.instructions ? (
            <div className="mb-2 rounded-2xl bg-card px-4 py-2">
              <MathText text={q.instructions} className="text-[14px] italic leading-relaxed text-warm-secondary" />
            </div>
          ) : null}
          {panel === 'fix' ? (
            <QuestionFixForm
              target={{ body: q.body, display_number: q.display_number, marks: q.marks, options: q.options_raw }}
              busy={busy}
              error={error}
              onError={setError}
              primaryLabel="Save and pass"
              onCancel={cancel}
              onSave={(changes) =>
                void run(async () => {
                  const edited = Object.keys(changes).length > 0;
                  if (edited) await api.editQuestion(q.id, q.version, changes, '');
                  try {
                    await api.setQuestionState(q.id, 'pass');
                  } catch (err) {
                    throw edited ? new WordsSavedNotPassed(err) : err;
                  }
                }, `Question ${label} fixed and passed.`, paperLive ? 'none-live' : Object.keys(changes).length > 0 ? 'reopen-words-stay' : 'reopen')
              }
              secondary={{
                label: 'Save, keep open',
                onSave: (changes) =>
                  void run(async () => {
                    if (Object.keys(changes).length === 0) {
                      setSaved('Nothing to save yet. Change the words, number or marks first.');
                      return;
                    }
                    await api.editQuestion(q.id, q.version, changes, '');
                    setSaved('Saved. Pass it when it reads right.');
                    setPanel(null);
                    onChanged();
                  }),
              }}
            />
          ) : (
            <div className="rounded-2xl bg-card p-4">
              <MathText text={q.body} className="break-words text-[16px] leading-relaxed text-foreground" />
              <OptionList options={Array.isArray(q.options_raw) ? (q.options_raw as RawOption[]) : null} />
            </div>
          )}
          {why.length > 0 ? (
            <ul className="mt-2 space-y-0.5 rounded-[12px] bg-card px-3 py-2 text-[13px] text-warm-secondary">
              {why.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-24 lg:self-start">
          <HodQuestionDiagrams items={diagrams} />
          <QuestionPicture api={api} paperId={q.paper_id} path={q.snippet_path ?? q.page_path} page={q.page} className="min-w-0" />
        </div>
      </div>

      {panel === 'back' || panel === 'aside' ? (
        <div className="mt-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-foreground">
            {panel === 'back' ? 'A note for the history (optional). The students do not see it.' : 'Why is it being left out? (required)'}
            <textarea
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              rows={2}
              disabled={busy}
              className="w-full rounded-xl bg-card p-3 text-[16px] font-normal outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          </label>
        </div>
      ) : null}

      {panel === 'toai' ? (
        <div className="mt-3" data-testid="send-to-ai-panel">
          <p className="mb-2 text-[13px] text-warm-secondary">
            The AI reads this question again against the saved paper and only fixes what the scanner broke. It comes back to you to check.
          </p>
          <ReasonBox
            id={`ai-reason-${q.id}`}
            label="What is wrong with this question? (required)"
            value={aiReason}
            onChange={setAiReason}
            disabled={busy}
            placeholder="For example: the table did not come through."
          />
        </div>
      ) : null}

      {saved ? (
        <p role="status" className="mt-2 text-[13px] text-foreground">
          {saved}
        </p>
      ) : null}
      {error && panel !== 'fix' ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}

      {panel === null && q.ai_redo_state === 'requested' ? (
        <div className="mt-3 rounded-2xl bg-brand-subtle px-4 py-3" data-testid="ai-redo-decision">
          <p className="mb-2 text-[14px] font-semibold text-foreground">
            Send this question back to the AI? Nothing goes to the AI unless you say yes. If you say yes it is marked "needs AI review"
            and the reason is kept.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={cn(actionToneClass('brand'), 'h-[46.5px]')} disabled={busy} onClick={() => decideAiRedo(true)}>
              {busy ? 'Saving...' : 'Yes, it needs AI review'}
            </button>
            <button type="button" className={actionToneClass('dark')} disabled={busy} onClick={() => decideAiRedo(false)}>
              No, keep it with me
            </button>
          </div>
        </div>
      ) : null}
      {panel === null && q.ai_redo_state === 'approved' ? (
        <p className="mt-3 rounded-2xl bg-card px-4 py-3 text-[13px] text-warm-secondary" data-testid="ai-redo-waiting">
          Waiting for the AI to read this again. You can still leave it out if you want to publish the paper without it.
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {panel === null ? (
          <>
            <button
              type="button"
              className={cn(actionToneClass('brand'), 'h-[46.5px]')}
              disabled={busy || !questionHasContent(q)}
              data-opens="golive"
              onClick={() => (goesLiveOnPass ? setPanel('golive') : void run(() => api.setQuestionState(q.id, 'pass'), `Question ${label} passed.`, passUndo))}
            >
              {busy ? 'Saving...' : 'Pass'}
            </button>
            {q.live_bank_question_id ? null : (
              <button type="button" className={actionToneClass('dark')} disabled={busy} onClick={() => { setSaved(null); setPanel('fix'); }} data-opens="fix">
                Fix
              </button>
            )}
            {canSendBack(q) ? (
              // Quieter than Pass on purpose (owner, 26 Nov 2026): only the main answer is orange.
              <button type="button" className={quietButton} disabled={busy} onClick={() => setPanel('back')} data-opens="back">
                Send back to students
              </button>
            ) : null}
            {paperLive ? null : (
              <button type="button" className={quietButton} disabled={busy} onClick={() => setPanel('aside')} data-opens="aside">
                Leave out
              </button>
            )}
            {canSendToAi(q) ? (
              <button type="button" className={quietButton} disabled={busy} onClick={() => { setSaved(null); setPanel('toai'); }} data-testid="send-to-ai-open" data-opens="toai">
                Send to AI
              </button>
            ) : null}
          </>
        ) : panel === 'fix' ? null : panel === 'golive' ? (
          <>
            <button
              type="button"
              className={cn(actionToneClass('brand'), 'h-[46.5px]')}
              disabled={busy}
              onClick={() => void run(() => api.setQuestionState(q.id, 'pass'), `Question ${label} passed. It is on the site now.`, 'none-live')}
            >
              {busy ? 'Saving...' : 'Pass, put it on the site'}
            </button>
            <button type="button" className={quietButton} disabled={busy} onClick={cancel} data-cancel>
              Cancel
            </button>
          </>
        ) : panel === 'toai' ? (
          <>
            <button
              type="button"
              className={cn(actionToneClass('brand'), 'h-[46.5px]')}
              disabled={busy || reasonProblem(aiReason) !== null}
              onClick={() => void sendToAi()}
              data-testid="send-to-ai-go"
            >
              {busy ? 'Sending...' : 'Send to the AI'}
            </button>
            <button type="button" className={quietButton} disabled={busy} onClick={cancel}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {panel === 'back' ? (
              <button
                type="button"
                className={cn(actionToneClass('brand'), 'h-[46.5px]')}
                disabled={busy}
                onClick={() => void run(() => api.sendBack(q.id, note.trim()), `Question ${label} sent back to the students.`, 'none-with-students')}
              >
                {busy ? 'Sending...' : 'Send it back'}
              </button>
            ) : (
              <button
                type="button"
                className={actionToneClass('dark')}
                disabled={busy || note.trim() === ''}
                onClick={() => void run(() => api.setQuestionState(q.id, 'set_aside', note.trim()), `Question ${label} left out.`)}
              >
                {busy ? 'Saving...' : 'Leave it out'}
              </button>
            )}
            <button type="button" className={quietButton} disabled={busy} onClick={cancel}>
              Cancel
            </button>
          </>
        )}
      </div>
      {sendUndo.left > 0 ? (
        <UndoStrip text={sentLine(label)} left={sendUndo.left} busy={undoingSend} onUndo={() => void takeBackSend()} />
      ) : null}
      {panel === 'golive' ? (
        <p role="status" className="mt-3 rounded-2xl bg-brand-subtle px-4 py-3 text-[14px] font-semibold text-foreground" data-testid="goes-live-warning">
          This goes on the site now. The paper is already live, so passing this question shows it to every visitor straight away, and it cannot
          be put back from here.
        </p>
      ) : null}
      {panel === null && goesLiveOnPass ? (
        <p className="mt-2 text-[12px] text-warm-meta" data-testid="live-paper-note">
          This paper is already live. Pass puts this question on the site at once, so you are asked first. Leaving it out is not possible on a live paper.
        </p>
      ) : null}
      {panel === null && q.live_bank_question_id ? (
        <p className="mt-2 text-[12px] text-warm-meta" data-testid="live-question-note">
          This question is already on the live site, so only an admin can change its words. {paperLive ? 'You can pass it or send it back to the students.' : 'You can pass it, send it back to the students, or leave it out.'}
        </p>
      ) : null}
      {panel === null && !questionHasContent(q) ? (
        <p className="mt-2 text-[12px] text-warm-meta">Pass is off because this question has no text, instructions or options. Fix it to add the words, or leave it out.</p>
      ) : null}
      {panel === null && q.review_bucket !== 'escalated' ? (
        <p className="mt-2 text-[12px] text-warm-meta">A student did not send this one up, so it cannot go back to them. {paperLive ? 'Pass it or fix it.' : 'Pass it, fix it or leave it out.'}</p>
      ) : null}
    </li>
  );
}

export function SettledLine({ s, busy, onUndo }: { s: Pick<Settled, 'what' | 'undo'>; busy: boolean; onUndo: () => void }) {
  const canUndo = s.undo === 'reopen' || s.undo === 'reopen-words-stay';
  const note = undoNote(s.undo);
  // The question's card was here and had the keyboard. It is gone, so this line takes it.
  const lineRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (document.activeElement === document.body) lineRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <li
      ref={lineRef}
      tabIndex={-1}
      className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] bg-mint px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
      data-testid="settled-line"
    >
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-foreground">{s.what}</p>
        {note ? (
          <p className="mt-0.5 text-[13px] text-warm-secondary" data-testid="undo-note">
            {note}
          </p>
        ) : null}
      </div>
      {canUndo ? (
        <button
          type="button"
          className="tap-44 rounded-full bg-card px-4 py-2 text-[14px] font-bold text-foreground transition-transform duration-150 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-disabled"
          disabled={busy}
          onClick={onUndo}
        >
          {busy ? 'Putting it back...' : 'Undo'}
        </button>
      ) : null}
    </li>
  );
}

function PaperQuestions({
  api,
  scope,
  paperId,
  paper,
  nextPaper,
}: {
  api: HodApi;
  scope: string;
  paperId: string;
  paper: HodNeedsYouPaper | null;
  /** The next paper with questions waiting, for the button after the last question. */
  nextPaper: HodNeedsYouPaper | null;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: NEEDS_YOU_QUESTIONS_KEY(scope, paperId),
    queryFn: () => api.needsYouQuestions(paperId),
    staleTime: 0,
    refetchOnMount: true,
  });
  const trailQ = useQuery({ queryKey: TRAIL_KEY(scope), queryFn: () => api.paperTrail(), staleTime: 30_000 });
  const stage = trailByPaper(trailQ.data ?? []).get(paperId)?.stage ?? 'needs_you';
  /** Already on the site: the list row says so, and the route trail says "live" for an approved paper. */
  const paperLive = Boolean(paper?.is_live) || stage === 'live';
  const [settled, setSettled] = useState<Record<string, Settled>>({});
  const [undoing, setUndoing] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);

  const refresh = () => refreshHod(qc, scope, 'needs-you');

  const server = useMemo(() => q.data ?? [], [q.data]);
  const merged = useMemo(() => {
    const ids = new Set(server.map((x) => x.id));
    const done = Object.values(settled).filter((s) => !ids.has(s.q.id));
    return [...server.map((x) => ({ q: x, settled: null as Settled | null })), ...done.map((s) => ({ q: s.q, settled: s }))].sort((a, b) => a.q.ord - b.q.ord);
  }, [server, settled]);

  async function undo(s: Settled) {
    setUndoing(s.q.id);
    setUndoError(null);
    try {
      await api.setQuestionState(s.q.id, 'reopen');
      setSettled((m) => {
        const next = { ...m };
        delete next[s.q.id];
        return next;
      });
      toast.success(`Question ${labelOf(s.q)} is back in the list.`);
      refresh();
    } catch (err) {
      setUndoError(errorWords(err));
      toast.error(`Question ${labelOf(s.q)} could not be put back. ${errorWords(err)}`);
    } finally {
      setUndoing(null);
    }
  }

  const title = paper?.title ?? 'This paper';
  const openCount = server.length;
  return (
    <div>
      <BackLink to={deskLink('needs-you')}>All papers waiting for you</BackLink>
      <div className="mb-3 rounded-[18px] bg-muted shadow-card p-4">
        <h2 className="text-balance text-[18px] font-bold text-foreground">{title}</h2>
        {paper ? (
          <p className="mt-0.5 text-[13px] text-warm-secondary">
            {[paper.school, paper.cls ? `Class ${paper.cls}` : null].filter(Boolean).join(' · ')}
          </p>
        ) : null}
        <RouteTrail stage={stage} className="mt-3" />
      </div>
      {/* loadGate, not isLoading: offline pauses a read (isLoading stays false) and "Nothing on this paper needs you" must not show. */}
      {loadGate(q) === 'loading' ? (
        <ListSkeleton label="Loading the questions" />
      ) : loadGate(q) === 'error' ? (
        <LoadError what="The questions" onRetry={() => void q.refetch()} />
      ) : (
        <>
          {undoError ? (
            <p role="alert" className="mb-3 rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-destructive">
              {undoError}
            </p>
          ) : null}
          {openCount === 0 ? (
            <div className="mb-3 space-y-2">
              <Notice tone="good">
                {merged.length > 0 ? 'Nothing else on this paper needs you.' : 'Nothing on this paper needs you.'}{' '}
                {stage === 'ready'
                  ? 'It is on the Ready to go live list.'
                  : 'When every question is settled, open the paper to put it on the Ready to go live list.'}
              </Notice>
              <div className="flex flex-wrap gap-2">
                {nextPaper ? (
                  <Link
                    to={deskLink('needs-you', nextPaper.audit_paper_id)}
                    className={cn(actionToneClass('brand'), 'h-[46.5px]')}
                    data-testid="next-needs-paper"
                    aria-label={`Next paper waiting for you: ${nextPaper.title}`}
                  >
                    Next paper waiting for you
                  </Link>
                ) : null}
                <Link to={deskLink('ready', paperId)} className={nextPaper ? actionToneClass('dark') : cn(actionToneClass('brand'), 'h-[46.5px]')}>
                  {stage === 'ready' ? 'Open it in Ready to go live' : 'Open it and put it on the Ready list'}
                </Link>
                <Link to={deskLink('needs-you')} className={quietButton}>
                  Back to the list
                </Link>
              </div>
              {nextPaper ? (
                <p className="text-[13px] text-warm-secondary">
                  Next: {nextPaper.title}, {nextPaper.escalated + nextPaper.admin_bucket === 1 ? '1 question' : `${nextPaper.escalated + nextPaper.admin_bucket} questions`} waiting.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mb-3 text-[13px] text-warm-secondary" data-testid="needs-count">
              {openCount === 1 ? '1 question is waiting for you.' : `${openCount} questions are waiting for you.`}
            </p>
          )}
          {openCount > 0 || merged.length > 0 ? <SendPaperToAi api={api} scope={scope} paperId={paperId} /> : null}
          <ul className="space-y-3">
            {merged.map(({ q: item, settled: s }) =>
              s ? (
                <SettledLine key={item.id} s={s} busy={undoing === item.id} onUndo={() => void undo(s)} />
              ) : (
                <QuestionCard
                  key={item.id}
                  q={item}
                  api={api}
                  paperLive={paperLive}
                  onChanged={refresh}
                  onAiChanged={() => refreshHod(qc, scope, 'send-to-ai')}
                  onSettled={(what, undo) => {
                    setSettled((m) => ({ ...m, [item.id]: { q: item, what, undo } }));
                    toast.success(what);
                    refresh();
                  }}
                />
              ),
            )}
          </ul>
        </>
      )}
    </div>
  );
}

function PaperList({ api, scope, sort, onSort }: { api: HodApi; scope: string; sort: NeedsSort; onSort: (s: NeedsSort) => void }) {
  const q = useQuery({ queryKey: NEEDS_YOU_KEY(scope), queryFn: () => api.needsYouPapers(), staleTime: 0, refetchOnMount: true });
  const trailQ = useQuery({ queryKey: TRAIL_KEY(scope), queryFn: () => api.paperTrail(), staleTime: 30_000 });
  const trail = useMemo(() => trailByPaper(trailQ.data ?? []), [trailQ.data]);
  const [search, setSearch] = useState('');
  // loadGate, not isLoading: offline pauses a read (isLoading stays false) and "Nothing is waiting for you" must not show.
  if (loadGate(q) === 'loading') return <ListSkeleton label="Loading the papers that need you" />;
  if (loadGate(q) === 'error') return <LoadError what="The papers that need you" onRetry={() => void q.refetch()} />;
  const everyPaper = sortNeedsPapers(q.data ?? [], sort);
  const list = everyPaper.filter((p) => matchesSearch(search, [p.title, p.school, p.cls]));
  if (everyPaper.length === 0) {
    return (
      <EmptyNote>
        Nothing is waiting for you. When students send a question up, or the computer cannot settle one, its paper appears here.
      </EmptyNote>
    );
  }
  const total = list.reduce((n, p) => n + waitingOn(p), 0);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-warm-secondary" data-testid="needs-summary">
          {total === 1 ? '1 question' : `${total} questions`} on {list.length === 1 ? '1 paper' : `${list.length} papers`} need you. Open a paper to settle its questions.
        </p>
        <label className="flex items-center gap-2 text-[13px] font-semibold text-warm-secondary">
          <span className="shrink-0">Sort</span>
          <select
            value={sort}
            onChange={(e) => onSort(e.target.value as NeedsSort)}
            className="min-h-11 rounded-xl bg-muted px-3 text-[16px] sm:text-[14px] font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
            data-testid="needs-sort"
          >
            {NEEDS_SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {everyPaper.length > 4 ? <ListSearch value={search} onChange={setSearch} /> : null}
      {list.length === 0 ? <EmptyNote>No paper matches. Clear the search.</EmptyNote> : <ListStep stage="needs_you" />}
      <ul className="space-y-3">
        {list.map((p) => (
          <li key={p.audit_paper_id} className="rounded-[18px] bg-muted shadow-card p-4" data-testid="needs-paper">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-foreground">{p.title}</p>
                <p className="mt-0.5 text-[12px] text-warm-meta">
                  {[p.school, p.cls ? `Class ${p.cls}` : null, p.is_live ? 'Already live' : null].filter(Boolean).join(' · ')}
                </p>
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="What is waiting">
                  {p.escalated > 0 ? (
                    <li className="rounded-full bg-brand-subtle px-3 py-1 text-[12px] font-semibold tabular-nums text-foreground">
                      {p.escalated} sent up by students
                    </li>
                  ) : null}
                  {p.admin_bucket > 0 ? (
                    <li className="rounded-full bg-card px-3 py-1 text-[12px] font-semibold tabular-nums text-foreground">
                      {p.admin_bucket} the computer could not settle
                    </li>
                  ) : null}
                  <li className="rounded-full bg-card px-3 py-1 text-[12px] tabular-nums text-warm-secondary">of {countNoun(p.total, 'question')}</li>
                </ul>
              </div>
              <Link to={deskLink('needs-you', p.audit_paper_id)} className={cn(actionToneClass('brand'), 'h-[46.5px] shrink-0')} aria-label={`Open ${p.title}`}>
                Open
              </Link>
            </div>
            <OwnStep stage={trail.get(p.audit_paper_id)?.stage} listStage="needs_you" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NeedsYouTab({ api, scope }: { api: HodApi; scope: string }) {
  const [params] = useSearchParams();
  const paperId = params.get('paper');
  const listQ = useQuery({ queryKey: NEEDS_YOU_KEY(scope), queryFn: () => api.needsYouPapers(), staleTime: 15_000 });
  // The order chosen on the list is also the order "Next paper waiting for you" follows.
  const [sort, setSort] = useState<NeedsSort>('most');
  if (paperId) {
    const ordered = sortNeedsPapers(listQ.data ?? [], sort);
    const paper = ordered.find((p) => p.audit_paper_id === paperId) ?? null;
    return <PaperQuestions key={paperId} api={api} scope={scope} paperId={paperId} paper={paper} nextPaper={nextNeedsPaper(ordered, paperId)} />;
  }
  return <PaperList api={api} scope={scope} sort={sort} onSort={setSort} />;
}
