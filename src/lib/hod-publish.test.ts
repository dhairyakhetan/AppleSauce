import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHECKS,
  CONFLICT_WORDS,
  MARK_WORDS,
  STILL_WITH_STUDENTS_WORDS,
  UNSAVED_TEXT,
  UNSAVED_TITLE,
  aiOnlyText,
  canLeaveOut,
  headingRun,
  liveOptionTexts,
  markedIds,
  nextReadyPaper,
  normalisePreviewQuestion,
  planLine,
  savedWords,
  withLineInFront,
  LIVE_FIELDS,
  NO_LIVE_FILTER,
  PUBLISH_FIELDS,
  TRAIL_STAGES,
  allChecksPass,
  buildQuestionChanges,
  canPublishNow,
  canSendBack,
  errorWords,
  fieldDirty,
  fieldPayload,
  fieldProblem,
  filterLivePapers,
  headerText,
  leftOutConfirmText,
  leftOutText,
  liveCounts,
  marksMismatch,
  missingDetails,
  normaliseChecks,
  normaliseLivePapers,
  normaliseNeedsQuestions,
  normaliseNeedsYouPapers,
  normalisePreview,
  normalisePreviewHeader,
  normaliseReadyPapers,
  normaliseTrail,
  normaliseTrustOverall,
  normaliseUploads,
  overallProgress,
  overallUnlocks,
  stageIndex,
  trailSentence,
  uploadDecisionProblem,
  whyItNeedsYou,
} from '@/lib/hod-publish';

const four = (ok: boolean[]) => CHECKS.map((c, i) => ({ key: c.key, label: c.label, ok: ok[i], detail: ok[i] ? '' : 'Not yet.' }));
const DASH = /[–—]/;

describe('the four checks', () => {
  it('always come back as four, in order, whatever the server sent', () => {
    expect(normaliseChecks(four([true, true, true, true])).map((c) => c.key)).toEqual(CHECKS.map((c) => c.key));
    expect(normaliseChecks([four([true, true, true, true])[2]]).map((c) => c.key)).toEqual(CHECKS.map((c) => c.key));
  });

  it('a check that did not load, or a payload that is not a list, is NOT ok', () => {
    expect(allChecksPass(normaliseChecks(null))).toBe(false);
    expect(allChecksPass(normaliseChecks('garbage'))).toBe(false);
    const partial = normaliseChecks([four([true, true, true, true])[0]]);
    expect(partial.filter((c) => c.ok)).toHaveLength(1);
    expect(allChecksPass(partial)).toBe(false);
  });

  it('only all four ok passes, and only a literal true counts', () => {
    expect(allChecksPass(normaliseChecks(four([true, true, true, true])))).toBe(true);
    expect(allChecksPass(normaliseChecks(four([true, true, true, false])))).toBe(false);
    expect(allChecksPass(normaliseChecks([{ key: 'questions_checked', ok: 'yes' }]))).toBe(false);
    expect(allChecksPass(null)).toBe(false);
    expect(allChecksPass([])).toBe(false);
  });
});

describe('Publish is enabled only when all four checks pass', () => {
  const ok = normaliseChecks(four([true, true, true, true]));
  it('is off while any check fails', () => {
    for (let i = 0; i < 4; i++) {
      const flags = [true, true, true, true];
      flags[i] = false;
      expect(canPublishNow(normaliseChecks(four(flags)), 0, true, true)).toBe(false);
    }
  });
  it('is on when all four pass and nothing is left out', () => {
    expect(canPublishNow(ok, 0, false, true)).toBe(true);
  });
  it('needs the left-out tick when questions are left out, and says how many', () => {
    expect(canPublishNow(ok, 3, false, true)).toBe(false);
    expect(canPublishNow(ok, 3, true, true)).toBe(true);
    expect(leftOutConfirmText(1)).toBe('I know 1 question is left out. It will not go live.');
    expect(leftOutConfirmText(3)).toBe('I know 3 questions are left out. They will not go live.');
  });
  it('is off for a paper that is not waiting', () => {
    expect(canPublishNow(ok, 0, true, false)).toBe(false);
  });
  it('the Publish step is wired to it, and shows the server refusal as written', () => {
    const src = readFileSync('src/components/hod/PublishFlow.tsx', 'utf8');
    expect(src).toContain('canPublishNow(data.checks, leftOutCount, confirmedLeftOut, waiting)');
    expect(src).toMatch(/disabled=\{!canPublish\}/);
    expect(src).toContain('notPublishedWords(err)');
    expect(readFileSync('src/lib/hod-publish.ts', 'utf8')).toContain('Not published. Nothing was changed.');
  });
});

describe('left out questions', () => {
  it('reads as N questions left out', () => {
    expect(leftOutText(0)).toBeNull();
    expect(leftOutText(1)).toBe('1 question left out');
    expect(leftOutText(12)).toBe('12 questions left out');
  });
});

describe('the route trail', () => {
  it('has the five stops in the pipeline words', () => {
    expect(TRAIL_STAGES.map((s) => s.label)).toEqual(['Read', 'Checking by students', 'Needs you', 'Ready', 'Live']);
    expect(stageIndex('needs_you')).toBe(2);
    expect(trailSentence('ready')).toBe('Where it is: step 4 of 5, Ready.');
  });
  it('drops rows with no id or an unknown stage', () => {
    const rows = normaliseTrail([{ audit_paper_id: 'a', stage: 'live', total: '4' }, { audit_paper_id: 'b', stage: 'mystery' }, { stage: 'read' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(4);
  });
});

describe('Needs you', () => {
  it('reads papers with their counts', () => {
    const [p] = normaliseNeedsYouPapers([{ audit_paper_id: 'a', title: 'Maths', escalated: 2, admin_bucket: '1', total: 30, is_live: false }]);
    expect(p).toMatchObject({ escalated: 2, admin_bucket: 1, total: 30, title: 'Maths' });
  });
  it('keeps the question words byte for byte and sorts by order', () => {
    const qs = normaliseNeedsQuestions([
      { id: 'q2', paper_id: 'p', ord: 5, body: 'second', review_bucket: 'admin' },
      { id: 'q1', paper_id: 'p', ord: 2, body: '  Solve   $x^2$  \n', review_bucket: 'escalated', marks: '3', flag_reasons: ['x', 4] },
      { paper_id: 'p', body: 'no id' },
    ]);
    expect(qs.map((q) => q.id)).toEqual(['q1', 'q2']);
    expect(qs[0].body).toBe('  Solve   $x^2$  \n');
    expect(qs[0].marks).toBe(3);
    expect(qs[0].flag_reasons).toEqual(['x']);
  });
  it('explains in plain words why a question came to the HOD', () => {
    const [esc, adm] = normaliseNeedsQuestions([
      { id: 'a', paper_id: 'p', ord: 1, body: 'b', review_bucket: 'escalated', escalated_by_name: 'Asha', reason: 'Wrong picture' },
      { id: 'b', paper_id: 'p', ord: 2, body: 'b', review_bucket: 'admin' },
    ]);
    expect(whyItNeedsYou(esc)).toBe('Asha asked you: Wrong picture');
    expect(whyItNeedsYou(adm)).toMatch(/could not settle/);
    expect(canSendBack(esc)).toBe(true);
    expect(canSendBack(adm)).toBe(false);
  });
  it('a fix sends only what changed, with the words exactly as typed', () => {
    const orig = { body: 'Find x', display_number: '4', marks: 2 };
    expect(buildQuestionChanges(orig, { body: 'Find x', number: '4', marks: '2' })).toEqual({ changes: {} });
    expect(buildQuestionChanges(orig, { body: ' Find  y\n', number: '4', marks: '2' })).toEqual({ changes: { body: ' Find  y\n' } });
    expect(buildQuestionChanges(orig, { body: 'Find x', number: '4(a)', marks: '2.5' })).toEqual({ changes: { display_number: '4(a)', marks: 2.5 } });
    // An emptied box is sent as null ("none"), so an HOD can take away a number or marks the page does not have.
    expect(buildQuestionChanges(orig, { body: 'Find x', number: '', marks: '' })).toEqual({ changes: { display_number: null, marks: null } });
    expect('error' in buildQuestionChanges(orig, { body: 'Find x', number: '4', marks: 'abc' })).toBe(true);
    expect('error' in buildQuestionChanges(orig, { body: '   ', number: '4', marks: '2' })).toBe(true);
  });
});

describe('Ready to go live', () => {
  it('reads each paper and works out all_ok from the four checks itself', () => {
    const [a, b] = normaliseReadyPapers([
      { audit_paper_id: 'a', title: 'A', question_count: 10, passed_count: 10, checks: four([true, true, true, true]), all_ok: false },
      { audit_paper_id: 'b', title: 'B', checks: four([true, false, true, true]), all_ok: true, kind: 'retro' },
    ]);
    expect(a.all_ok).toBe(true);
    expect(b.all_ok).toBe(false);
    expect(b.kind).toBe('retro');
  });

  const preview = {
    paper: {
      audit_paper_id: 'p1',
      title: 'Economics ICSE 2023',
      approval_state: 'awaiting',
      kind: 'new',
      header: { school: 'S', cls: 'X', subject: 'Eco', board: 'ICSE', year: 'year-unknown', marks: '80', allowed_time_minutes: 150, general_instructions: 'Answer all.' },
      marks_from_questions: 70,
    },
    questions: [
      { id: 'b', ord: 2, kind: 'question', state: 'set_aside', body: 'x', set_aside_reason: 'torn' },
      { id: 'a', ord: 1, kind: 'question', state: 'passed', body: '  verbatim  ', has_picture: true, picture_staged: false },
      { id: 's', ord: 0, kind: 'section_break', state: 'section', body: 'SECTION A' },
    ],
    counts: { total: 2, passed: 1, open: 0, set_aside: 1 },
    pages: [{ page: 1, object_path: 'pages/p1/1.jpg' }, { page: 2 }],
    checks: four([false, true, true, true]),
  };
  it('reads the preview: ordered rows, numbers as numbers, placeholder year as unknown', () => {
    const p = normalisePreview(preview);
    expect(p.questions.map((q) => q.id)).toEqual(['s', 'a', 'b']);
    expect(p.questions[1].body).toBe('  verbatim  ');
    expect(p.paper.header.marks).toBe(80);
    expect(p.paper.header.year).toBeNull();
    expect(p.counts.set_aside).toBe(1);
    expect(p.pages).toHaveLength(1);
    expect(allChecksPass(p.checks)).toBe(false);
  });
  it('refuses a payload that is not a paper', () => {
    expect(() => normalisePreview({})).toThrow();
    expect(() => normalisePreview(null)).toThrow();
  });
  it('names the missing paper details in the words of the check', () => {
    const check = (ok: boolean, detail: string) => [{ key: 'header_complete' as const, ok, detail }];
    expect(missingDetails(check(false, 'Missing: year, time allowed, general instructions.'))).toBe('year, time allowed, general instructions');
    expect(missingDetails(check(true, 'All the paper details are filled in.'))).toBeNull();
    expect(missingDetails(check(false, 'This check did not load. Refresh the page.'))).toBeNull();
    expect(missingDetails([])).toBeNull();
  });
  it('warns when the header marks and the question marks disagree', () => {
    const row = (id: string, marks: number | null, more: Record<string, unknown> = {}) => ({ id, ord: 1, kind: 'question', state: 'passed', body: 'x', marks, ...more });
    const warning = (marks: number | null, rows: unknown[], general: string | null = null) =>
      marksMismatch({ marks, general_instructions: general }, normalisePreview({ ...preview, questions: rows }).questions);
    expect(warning(80, [row('a', 40), row('b', 30)])).toMatch(/80 marks.*70/);
    expect(warning(70, [row('a', 40), row('b', 30)])).toBeNull();
    expect(warning(null, [row('a', 40)])).toBeNull();
    // Both sides of an OR are typed, a student answers one. A side can have its own parts.
    const or = [row('a', 5), row('b', null, { alternative_group: 'g' }), row('b1', 2, { parent_id: 'b' }), row('b2', 3, { parent_id: 'b' }), row('c', 5, { alternative_group: 'g' })];
    expect(warning(10, or)).toBeNull();
    expect(warning(15, or)).toMatch(/15 marks.*add up to 10 \(each OR counted once\)/);
    // "Attempt any four": the sum is not meant to match.
    expect(warning(40, [row('a', 40), row('b', 30, { instructions: 'Attempt any one question.' })])).toBeNull();
    expect(warning(40, [row('s', null, { kind: 'section_break', state: 'section', body: 'SECTION B (Attempt any four)' }), row('a', 60)])).toBeNull();
    expect(warning(40, [row('a', 60)], 'Answer any two.')).toBeNull();
    // A question left out, or with no marks, makes the sum short; too much is still wrong.
    expect(warning(80, [row('a', 70), row('b', 10, { state: 'set_aside' })])).toBeNull();
    expect(warning(80, [row('a', 70), row('b', null)])).toBeNull();
    expect(warning(60, [row('a', 70), row('b', null)])).toMatch(/60 marks.*70/);
  });
});

describe('the header fields', () => {
  const def = (k: string) => [...PUBLISH_FIELDS].find((f) => f.key === k)!;
  it('lists the fields the owner named, and the live list leaves out the board-paper switch', () => {
    expect(PUBLISH_FIELDS.map((f) => f.key)).toEqual(
      expect.arrayContaining(['cls', 'subject', 'board', 'year', 'school', 'exam', 'marks', 'allowed_time_minutes', 'general_instructions', 'incomplete_note']),
    );
    expect(LIVE_FIELDS.some((f) => f.key === 'is_board_paper')).toBe(false);
  });
  it('offers the two "not printed" switches next to their fields, never in the live list, and never as unset', () => {
    const keys = PUBLISH_FIELDS.map((f) => f.key as string);
    expect(keys.indexOf('time_not_printed')).toBe(keys.indexOf('allowed_time_minutes') + 1);
    expect(keys.indexOf('instructions_not_printed')).toBe(keys.indexOf('general_instructions') + 1);
    for (const k of ['time_not_printed', 'instructions_not_printed']) {
      // A plain tick box that saves at once ("This paper prints no time"), not a Yes/No with its own Save.
      expect(def(k)).toMatchObject({ kind: 'tick', noUnset: true });
      expect(def(k).label).toMatch(/^This paper prints no /);
      expect(LIVE_FIELDS.some((f) => f.key === k)).toBe(false);
    }
  });
  it('reads the flags from the header as booleans and treats an old server answer as "printed"', () => {
    expect(normalisePreviewHeader({ time_not_printed: true, instructions_not_printed: 'true' })).toMatchObject({
      time_not_printed: true,
      instructions_not_printed: true,
    });
    expect(normalisePreviewHeader({})).toMatchObject({ time_not_printed: false, instructions_not_printed: false });
    expect(headerText(normalisePreviewHeader({ time_not_printed: true }), 'time_not_printed')).toBe('true');
    expect(headerText(normalisePreviewHeader({}), 'instructions_not_printed')).toBe('false');
  });
  it('refuses blank required fields and bad numbers in plain words', () => {
    expect(fieldProblem(def('cls'), '  ')).toBe('This cannot be left blank.');
    expect(fieldProblem(def('year'), '')).toBeNull();
    expect(fieldProblem(def('marks'), '1001')).toMatch(/0 to 1000/);
    expect(fieldProblem(def('marks'), '80')).toBeNull();
    expect(fieldProblem(def('allowed_time_minutes'), '2.5')).toMatch(/whole number/);
    expect(fieldProblem(def('allowed_time_minutes'), '150')).toBeNull();
  });
  it('trims short fields but sends instructions as typed, and only a change counts as dirty', () => {
    expect(fieldPayload(def('school'), '  Hill  ')).toBe('Hill');
    expect(fieldPayload(def('general_instructions'), ' a\n b ')).toBe(' a\n b ');
    expect(fieldDirty(def('school'), 'Hill ', 'Hill')).toBe(false);
    expect(fieldDirty(def('school'), 'Hills', 'Hill')).toBe(true);
  });
  it('keeps one spelling for each class and board', () => {
    for (const typed of ['10', 'x', ' Class 10 ', '10th']) expect(fieldPayload(def('cls'), typed)).toBe('X');
    expect(fieldPayload(def('board'), 'icse')).toBe('ICSE');
    expect(fieldPayload(def('board'), 'West Bengal Board')).toBe('West Bengal Board');
    expect(fieldProblem(def('cls'), '10')).toBeNull();
    expect(fieldProblem(def('cls'), 'XA/B')).toMatch(/I to XII/);
    expect(fieldProblem(def('year'), '2022-23')).toBeNull();
    expect(fieldDirty(def('cls'), '10', 'X')).toBe(false);
    // A paper read as "10" by the scanner: not touched yet, so nothing to save; typing X can be saved.
    expect(fieldDirty(def('cls'), '10', '10')).toBe(false);
    expect(fieldDirty(def('cls'), 'X', '10')).toBe(true);
  });
});

describe('Live papers', () => {
  const rows = normaliseLivePapers([
    { paper_id: '1', title: 'A', subject: 'Maths', cls: 'X', school: 'Hill', is_published: true },
    { paper_id: '2', title: 'B', subject: 'Physics', cls: 'XII', school: 'River', is_published: false, hidden_reason: 'dup' },
    { paper_id: '3', title: 'C', subject: 'Maths', cls: 'XII', school: 'Hill', is_published: true, waiting_you: 2 },
  ]);
  it('counts Live and Hidden only', () => {
    expect(liveCounts(rows)).toEqual({ live: 2, hidden: 1 });
  });
  it('filters by status, subject, class and text', () => {
    expect(filterLivePapers(rows, { ...NO_LIVE_FILTER, status: 'hidden' }).map((r) => r.paper_id)).toEqual(['2']);
    expect(filterLivePapers(rows, { ...NO_LIVE_FILTER, subject: 'Maths' })).toHaveLength(2);
    expect(filterLivePapers(rows, { ...NO_LIVE_FILTER, subject: 'Maths', cls: 'XII' }).map((r) => r.paper_id)).toEqual(['3']);
    expect(filterLivePapers(rows, { ...NO_LIVE_FILTER, q: 'river' }).map((r) => r.paper_id)).toEqual(['2']);
  });
});

describe('Student uploads', () => {
  it('reads rows and never carries a contact', () => {
    const [u] = normaliseUploads([{ id: 'u', status: 'pending', file_paths: ['a/b.pdf'], submitter_name: 'Ishaan', phone: '999' }]);
    expect(u.file_count).toBe(1);
    expect(Object.keys(u)).not.toContain('phone');
  });
  it('rejecting needs a reason; approving does not', () => {
    expect(uploadDecisionProblem('rejected', '  ')).toBe('Say why it is rejected.');
    expect(uploadDecisionProblem('rejected', 'Too dark')).toBeNull();
    expect(uploadDecisionProblem('approved', '')).toBeNull();
  });
});

describe('AI trust: the overall counter', () => {
  it('reads a one-row table and says X of 100 checks', () => {
    const o = normaliseTrustOverall([{ checks_done: 34, agreed: 31, changed: 3, threshold: 100, reached: false, agreement_rate: 0.9118 }]);
    expect(overallProgress(o)).toBe('34 of 100 checks');
    expect(o.reached).toBe(false);
    expect(overallUnlocks(o)).toMatch(/66 more checks to go/);
  });

  it('never prints past the bar: at or above 100 it says 100 of 100, reached', () => {
    const at = normaliseTrustOverall([{ checks_done: 100, agreed: 98, changed: 2, threshold: 100, reached: true, agreement_rate: 0.98 }]);
    const past = normaliseTrustOverall([{ checks_done: 250, agreed: 240, changed: 10, threshold: 100, reached: true, agreement_rate: 0.96 }]);
    expect(overallProgress(at)).toBe('100 of 100 checks, reached');
    expect(overallProgress(past)).toBe('100 of 100 checks, reached');
  });
  it('shows no rate before any check, and says what it unlocks once reached', () => {
    const none = normaliseTrustOverall({ checks_done: 0, threshold: 100, reached: false, agreement_rate: 0 });
    expect(none.agreement_rate).toBeNull();
    const done = normaliseTrustOverall({ checks_done: 120, agreed: 110, changed: 10, threshold: 100, reached: true });
    expect(done.reached).toBe(true);
    expect(overallUnlocks(done)).toMatch(/approve clean questions/);
  });
});

describe('error words', () => {
  it('shows the server sentence as written', () => {
    expect(errorWords({ message: 'This paper cannot go live yet. Every question is checked: 12 questions are set aside.' })).toBe(
      'This paper cannot go live yet. Every question is checked: 12 questions are set aside.',
    );
  });
  it('explains a stale version, and falls back when there is no message', () => {
    expect(errorWords({ code: '40001', message: 'x' })).toMatch(/Someone else saved this first/);
    expect(errorWords({ code: '40001', message: 'x' })).toMatch(/The box now shows their words/);
    expect(errorWords(null)).toMatch(/Nothing was changed/);
  });
  it('never shows raw database wording, and says the student-checker refusal plainly', () => {
    const fallback = 'That did not go through. Nothing was changed. Try again.';
    expect(errorWords({ code: '22023', message: 'state must be pass, set_aside or reopen' })).toBe(fallback);
    expect(errorWords({ code: '23514', message: 'new row for relation "audit_questions" violates check constraint "x"' })).toBe(fallback);
    expect(errorWords({ code: 'PGRST202', message: 'Could not find the function public.hod_x(p_id) in the schema cache' })).toBe(fallback);
    expect(errorWords({ code: '55000', message: 'This question is still with the student checkers.' })).toMatch(/A student checker still has this question/);
    expect(errorWords({ code: '22023', message: 'Say why the question is set aside' })).toBe('Say why the question is set aside.');
    expect(errorWords({ code: 'P0002', message: '' })).toMatch(/could not be found/);
  });
});

describe('copy', () => {
  it('has no em or en dashes', () => {
    const words = [
      ...TRAIL_STAGES.flatMap((s) => [s.label, s.hint]),
      ...CHECKS.flatMap((c) => [c.label, c.short, c.fixHint]),
      ...PUBLISH_FIELDS.flatMap((f) => [f.label, f.hint ?? '']),
      leftOutConfirmText(2),
      overallUnlocks(normaliseTrustOverall({ checks_done: 1, threshold: 100 })),
      overallUnlocks(normaliseTrustOverall({ checks_done: 100, threshold: 100, reached: true })),
    ];
    for (const w of words) expect(w).not.toMatch(DASH);
  });
});

describe('go-live screen helpers (owner audit, 26 Nov 2026)', () => {
  const pq = (over: Record<string, unknown>) => normalisePreviewQuestion({ id: `q${String(over.ord)}`, kind: 'question', state: 'passed', body: 'w', version: 1, ...over })!;

  it('gives the options the same label the live page gets, without touching the words', () => {
    expect(liveOptionTexts([{ label: 'a', text: 'Delhi' }, { label: 'b', text: 'b) Kolkata' }, 'Mumbai', { label: '', text: '$x^2$' }])).toEqual([
      '(a) Delhi',
      'b) Kolkata',
      'Mumbai',
      '$x^2$',
    ]);
    expect(liveOptionTexts(null)).toEqual([]);
  });

  it('works out where a heading or instruction line really shows on the live site', () => {
    const qs = [
      pq({ ord: 1, kind: 'section_break', state: 'section', body: 'Section A' }),
      pq({ ord: 2, section_label: 'SECTION A' }),
      pq({ ord: 3, kind: 'section_instruction', state: 'section', body: 'Answer any two.' }),
      pq({ ord: 4, instructions: 'Answer any two.' }),
      pq({ ord: 5, kind: 'section_break', state: 'section', body: 'Section B' }),
      pq({ ord: 6 }),
      pq({ ord: 7 }),
      pq({ ord: 8, kind: 'master_instruction', state: 'section', body: 'All questions carry marks.' }),
      pq({ ord: 9, kind: 'section_break', state: 'section', body: 'The end' }),
    ];
    expect(planLine(qs, 'q1', null)).toEqual({ target: 'heading', questionIds: ['q2', 'q4'], covered: true });
    expect(planLine(qs, 'q3', null)).toEqual({ target: 'instruction', questionIds: ['q4'], covered: true });
    expect(planLine(qs, 'q5', null)).toEqual({ target: 'heading', questionIds: ['q6', 'q7'], covered: false });
    expect(planLine(qs, 'q8', 'Read carefully.')).toMatchObject({ target: 'general', covered: false });
    expect(planLine(qs, 'q8', 'Read carefully. All questions carry marks.')).toMatchObject({ target: 'general', covered: true });
    expect(planLine(qs, 'q9', null)).toEqual({ target: 'none', questionIds: [], covered: false });
    expect(withLineInFront('Answer any two.', null)).toBe('Answer any two.');
    expect(withLineInFront('Answer any two.', 'Show working')).toBe('Answer any two.\nShow working');
  });

  it('finds the questions under one heading, and the marked questions for Show me', () => {
    const qs = [
      pq({ ord: 1, section_label: 'Part I' }),
      pq({ ord: 2, section_label: 'Part I', scanner_junk: true }),
      pq({ ord: 3, section_label: 'Part II', state: 'open' }),
      pq({ ord: 4, has_picture: true, picture_staged: false }),
      pq({ ord: 5, scanner_junk: true, state: 'set_aside' }),
    ];
    expect(headingRun(qs, 'q1')).toEqual(['q1', 'q2']);
    expect(markedIds('junk', qs)).toEqual(['q2']);
    expect(markedIds('open', qs)).toEqual(['q3']);
    expect(markedIds('pictures', qs)).toEqual(['q4']);
    expect(savedWords({ display_number: '7', number_path: null })).toBe('Question 7 saved.');
    expect(savedWords({ display_number: null, number_path: '?' })).toBe('Question saved.');
  });

  it('offers Leave it out only where the server accepts it', () => {
    expect(canLeaveOut({ review_bucket: 'admin', state: 'passed' })).toBe(true);
    expect(canLeaveOut({ review_bucket: 'escalated', state: 'open' })).toBe(true);
    expect(canLeaveOut({ review_bucket: 'kid', state: 'passed' })).toBe(false);
    expect(canLeaveOut({ review_bucket: 'admin', state: 'set_aside' })).toBe(false);
  });

  it('reads the "checked by the AI only" count and says what to do in plain words', () => {
    const [qc] = normaliseChecks([{ key: 'questions_checked', label: 'Every question is checked', ok: false, detail: 'x', ai_only: 2 }]);
    expect(qc.ai_only).toBe(2);
    expect(aiOnlyText(2)).toMatch(/^2 questions were passed by the AI with no person checking\. .*Tell the owner, or use Publish anyway/);
    expect(aiOnlyText(0)).toBeNull();
  });

  it('picks the next paper ready to go live, preferring one that passes every check', () => {
    const ok = CHECKS.map((c) => ({ key: c.key, label: c.label, ok: true, detail: '' }));
    const bad = CHECKS.map((c, i) => ({ key: c.key, label: c.label, ok: i > 0, detail: '' }));
    const paper = (id: string, checks: typeof ok) => ({ audit_paper_id: id, checks }) as unknown as Parameters<typeof nextReadyPaper>[0][number];
    expect(nextReadyPaper([paper('a', ok), paper('b', bad), paper('c', ok)], 'a')?.audit_paper_id).toBe('c');
    expect(nextReadyPaper([paper('a', ok), paper('b', bad)], 'a')).toBeNull();
    expect(nextReadyPaper([paper('a', ok)], 'a')).toBeNull();
  });

  it('uses no dashes in the new words', () => {
    for (const w of [CONFLICT_WORDS, STILL_WITH_STUDENTS_WORDS, UNSAVED_TITLE, UNSAVED_TEXT, aiOnlyText(1) ?? '', ...Object.values(MARK_WORDS).flatMap((m) => [m.one, m.chip])]) {
      expect(w).not.toMatch(/[–—]/);
    }
  });
});
