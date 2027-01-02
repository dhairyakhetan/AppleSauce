/**
 * The go-live half of the HOD desk's in-memory fake (dummy mode, test builds
 * only): Needs you, Ready to go live and its preview, Student uploads, Live
 * papers, the route trail, the desk counts, the overall AI trust counter and
 * "Why this paper?". Every paper, school and question here is MADE UP.
 *
 * It copies the server's rules, in the server's words: a question the students
 * still own cannot be passed or set aside; set-aside needs a note; the four
 * checks are worked out from the data; approving a paper that fails a check, or
 * one with questions left out that were not confirmed, is refused with the
 * server's sentence; hiding needs a reason; rejecting an upload needs a note.
 */

import type { AiTrustOverall, AssignmentExplanation, HodAiRedoItem, HodCheck, HodDeskCounts, HodLivePaper, HodNeedsQuestion, HodNeedsYouPaper, HodPreview, HodReadyPaper, HodStudentUpload, HodTrailRow, LivePaperTexts, OverrideMark, PreviewHeader, PreviewQuestion, TrailStage, UploadStatus } from '@/lib/hod-publish';
import { CHECKS, OVERRIDE_MAX_REASON, OVERRIDE_MIN_REASON, allChecksPass, fieldProblem, PUBLISH_FIELDS, LIVE_FIELDS, normaliseChecks } from '@/lib/hod-publish';
import type { PaperSendResult, UnqueuedPaper } from '@/lib/hod-api';
import type { PaperAiCounts } from '@/lib/hod-send-to-ai';
import { dummyPageDataUrl, dummyPictureDataUrl } from '@/dummy/checker-fixtures';
import type { StagePictureItem } from '@/lib/stage-pictures';

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function pgError(message: string, code = '22023') {
  return Object.assign(new Error(message), { code, message, details: null, hint: null });
}

type Pile = 'students' | 'escalated' | 'admin';

interface FQ {
  id: string;
  ord: number;
  kind: 'question' | 'section_break' | 'master_instruction';
  parent_id: string | null;
  display_number: string | null;
  instructions: string | null;
  section_label?: string | null;
  /** The OR group the live page draws an "OR" between (the real preview does not send it yet). */
  alternative_group?: string | null;
  body: string;
  options: unknown[] | null;
  marks: number | null;
  figure_path: string | null;
  figure_storage_path: string | null;
  has_picture: boolean;
  picture_staged: boolean;
  page: number | null;
  page_path: string | null;
  snippet_path: string | null;
  state: 'passed' | 'open' | 'set_aside';
  pile: Pile;
  version: number;
  set_aside_reason: string | null;
  scanner_junk: boolean;
  flag_reasons: string[];
  escalated_by_name: string | null;
  escalated_at: string | null;
  reason: string | null;
  ai_review_reason: string | null;
  ai_redo_state: 'requested' | 'approved' | 'redone' | null;
  ai_redo_reason: string | null;
  /** An HOD sent it to the AI themselves (hod_send_to_ai). */
  ai_redo_by_hod?: boolean;
  /** What it was before an HOD sent it, so Undo can put it back. */
  ai_redo_undo?: { pile: Pile; state: FQ['ai_redo_state']; reason: string | null; by_hod: boolean; request: string | null };
  /** Cleared by the computer (AI auto-clear, 20261218100000): passed with no student check, tagged yellow for the HOD. */
  computer_cleared?: boolean;
}

interface FP {
  id: string;
  title: string;
  approval: 'none' | 'awaiting' | 'approved';
  kind: 'new' | 'retro';
  queued_at: string | null;
  live_id: string | null;
  header: PreviewHeader;
  questions: FQ[];
}

export const GL = {
  maths: 'e1000000-0000-4000-8000-000000000001',
  physics: 'e1000000-0000-4000-8000-000000000002',
  history: 'e1000000-0000-4000-8000-000000000004',
  eco: 'e1000000-0000-4000-8000-000000000006',
  nopic: 'e1000000-0000-4000-8000-000000000007',
  chem: 'e1000000-0000-4000-8000-000000000008',
  econ2: 'e1000000-0000-4000-8000-000000000009',
  commerce: 'e1000000-0000-4000-8000-000000000003',
};

const header = (over: Partial<PreviewHeader>): PreviewHeader => ({
  school: null,
  school_raw: null,
  is_board_paper: false,
  has_school: true,
  cls: null,
  subject: null,
  board: null,
  year: null,
  exam: null,
  marks: null,
  allowed_time_minutes: null,
  general_instructions: null,
  incomplete_note: null,
  instructions_not_printed: false,
  time_not_printed: false,
  ...over,
});

let seq = 0;
let requestSeq = 0;
const q = (over: Partial<FQ> & Pick<FQ, 'ord' | 'body'>): FQ => ({
  id: `f1000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
  kind: 'question',
  parent_id: null,
  display_number: String(over.ord),
  instructions: null,
  options: null,
  marks: 2,
  figure_path: null,
  figure_storage_path: null,
  has_picture: false,
  picture_staged: false,
  page: 1,
  page_path: null,
  snippet_path: null,
  state: 'passed',
  pile: 'students',
  version: 1,
  set_aside_reason: null,
  scanner_junk: false,
  flag_reasons: [],
  escalated_by_name: null,
  escalated_at: null,
  reason: null,
  ai_review_reason: null,
  ai_redo_state: null,
  ai_redo_reason: null,
  ...over,
});

const TABLE_BODY = 'The table shows the marks of four pupils.\n<table><tr><th>Pupil</th><th>Marks</th></tr><tr><td>Asha</td><td>18</td></tr><tr><td>Nikhil</td><td>15</td></tr><tr><td>Tara</td><td>20</td></tr></table>\nFind the mean mark.';

function seedPapers(): FP[] {
  seq = 0;
  const maths: FP = {
    id: GL.maths,
    title: 'ICSE Class X Mathematics, 2024',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Sample Hill School', cls: 'X', subject: 'Mathematics', board: 'ICSE', year: '2024', exam: 'Prelims' }),
    questions: [
      q({ ord: 1, body: 'Choose the correct answer. The value of $3^2$ is', options: ['6', '9', '12', '27'], marks: 1 }),
      q({ ord: 2, body: TABLE_BODY, marks: 3 }),
      q({
        ord: 4,
        display_number: '4(ii)',
        body: '(ii) Solve for $x$ and verify your answer: $$2x^2 - 7x + 3 = 0$$',
        marks: 3,
        page: 2,
        snippet_path: 'dummy/q-quadratic.png',
        state: 'open',
        pile: 'escalated',
        version: 2,
        escalated_by_name: 'Asha Reviewer',
        escalated_at: minutesAgo(12),
        reason: 'The picture is of a different question',
      }),
      q({
        ord: 5,
        body: 'Find the area of a circle of radius 7 cm. Take pi as 22/7. [2] 6. Find its circumference. [2]',
        marks: 2,
        page: 2,
        page_path: `pages/${GL.maths}/2.jpg`,
        state: 'open',
        pile: 'admin',
        flag_reasons: ['two_questions_in_one'],
        ai_review_reason: 'This looks like two questions joined together.',
      }),
    ],
  };
  const physics: FP = {
    id: GL.physics,
    title: 'ISC Class XII Physics, 2023',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Riverside Academy', cls: 'XII', subject: 'Physics', board: 'ISC', year: '2023', exam: 'Pre-board' }),
    questions: [
      q({ ord: 6, body: 'Define the unit of power.', marks: 2 }),
      q({
        ord: 7,
        body: '7. State two uses of a lever in daily life. [2] 8. Define power. Give its unit. [2]',
        page: 2,
        page_path: `pages/${GL.physics}/2.jpg`,
        state: 'open',
        pile: 'escalated',
        escalated_by_name: 'Nikhil K',
        escalated_at: minutesAgo(70),
        reason: 'Two questions are joined and the second is cut off',
        // A student asked for the AI to read this one again; the HOD has not answered yet (the Yes / No card shows).
        ai_redo_state: 'requested',
        ai_redo_reason: 'Two questions are joined and the second is cut off',
      }),
    ],
  };
  const nopic: FP = {
    id: GL.nopic,
    title: 'ICSE Class X Geography, 2021',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Greenfield School', cls: 'X', subject: 'Geography', board: 'ICSE', year: '2021', exam: 'Prelims' }),
    questions: [
      q({
        ord: 2,
        body: 'Define latitude and longitude in one sentence each.',
        page: null,
        state: 'open',
        pile: 'escalated',
        escalated_by_name: 'Nikhil K',
        escalated_at: minutesAgo(180),
        reason: 'The page pictures are missing',
      }),
    ],
  };
  const eco: FP = {
    id: GL.eco,
    title: 'ISC Class XII Economics, 2025',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Riverside Academy', cls: 'XII', subject: 'Economics', board: 'ISC', year: '2025', exam: 'Prelims' }),
    questions: [
      q({
        ord: 5,
        body: 'Name the three main types of rainfall and give one example of a place where each is found.',
        marks: 4,
        state: 'open',
        pile: 'admin',
        ai_review_reason: 'The words may have been scanned wrongly.',
      }),
    ],
  };
  const history: FP = {
    id: GL.history,
    title: 'ICSE Class X History and Civics, 2025',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Greenfield School', cls: 'X', subject: 'History & Civics', board: 'ICSE', year: '2025' }),
    questions: [q({ ord: 1, body: 'Who founded the Indian National Congress?', state: 'open', pile: 'students' }), q({ ord: 2, body: 'Name one cause of the Revolt of 1857.', state: 'open', pile: 'students' })],
  };
  const commerce: FP = {
    id: GL.commerce,
    title: 'ISC Class XI Commerce, 2022',
    approval: 'none',
    kind: 'new',
    queued_at: null,
    live_id: null,
    header: header({ school: 'Lakeview Institute', cls: 'XI', subject: 'Commerce', board: 'ISC', year: '2022' }),
    questions: [q({ ord: 1, body: 'Define a partnership.', state: 'open', pile: 'students' })],
  };
  const chem: FP = {
    id: GL.chem,
    title: 'ICSE Class IX Chemistry, 2024',
    approval: 'awaiting',
    kind: 'new',
    queued_at: minutesAgo(60 * 20),
    live_id: null,
    header: header({
      school: 'Sample Hill School',
      cls: 'IX',
      subject: 'Chemistry',
      board: 'ICSE',
      year: '2024',
      exam: 'Annual',
      marks: 8,
      allowed_time_minutes: 90,
      general_instructions: 'Answer all questions.\nThe marks for each question are in brackets [ ].',
    }),
    questions: [
      q({ ord: 0, kind: 'section_break', body: 'SECTION A', display_number: null, marks: null }),
      // Cleared by the computer (AI auto-clear): tagged yellow on the preview, and can be sent back to the checkers.
      q({ ord: 1, body: 'Name the gas given off when zinc reacts with dilute sulphuric acid.', marks: 2, computer_cleared: true }),
      q({
        ord: 2,
        body: 'Look at the diagram of the apparatus and name the part marked $A$.',
        marks: 2,
        has_picture: true,
        picture_staged: true,
        figure_path: 'dummy/q-quadratic.png',
        figure_storage_path: 'dummy/q-quadratic.png',
      }),
      q({ ord: 3, body: 'Balance: $\\mathrm{H_2 + O_2 \\to H_2O}$', marks: 2, alternative_group: 'or-3', computer_cleared: true }),
      q({ ord: 4, display_number: '3', body: 'State one use of a catalyst.', marks: 2, alternative_group: 'or-3' }),
    ],
  };
  const econ2: FP = {
    id: GL.econ2,
    title: 'ISC Class XII Economics, 2023',
    approval: 'awaiting',
    kind: 'new',
    queued_at: minutesAgo(60 * 50),
    live_id: null,
    header: header({ school: 'Riverside Academy', cls: 'XII', subject: 'Economics', board: 'ISC', year: null, exam: 'Prelims', marks: 12 }),
    questions: [
      q({ ord: 1, body: 'What is meant by opportunity cost?', marks: 3 }),
      q({ ord: 2, body: 'Scanned with CamScanner\nDistinguish between a market and a mall.', marks: 3, scanner_junk: true, pile: 'admin' }),
      q({
        ord: 3,
        body: 'Study the graph and say what happens to price when demand rises.',
        marks: 3,
        has_picture: true,
        picture_staged: false,
        figure_storage_path: 'dummy/q-quadratic.png',
        // Came to the HOD, so it can be left out from the preview (the server's rule).
        pile: 'admin',
      }),
      q({ ord: 4, body: 'Explain the law of diminishing returns.', marks: 3, state: 'set_aside', set_aside_reason: 'The scan is torn here' }),
    ],
  };
  return [maths, physics, nopic, eco, history, commerce, chem, econ2];
}

const LIVE_SEED: HodLivePaper[] = [
  ['live-1', 'ICSE Class X Mathematics, 2022', 'Mathematics', 'X', 'Sample Hill School', 'ICSE', '2022', 'Prelims', 80, 22, 150],
  ['live-2', 'ICSE Class X Physics, 2022', 'Physics', 'X', 'Riverside Academy', 'ICSE', '2022', 'Prelims', 80, 18, 120],
  ['live-3', 'ISC Class XII Chemistry, 2021', 'Chemistry', 'XII', 'Lakeview Institute', 'ISC', '2021', 'Pre-board', 70, 25, 180],
  ['live-4', 'ICSE Class IX Biology, 2023', 'Biology', 'IX', 'Greenfield School', 'ICSE', '2023', 'Annual', 50, 16, 90],
  ['live-5', 'ISC Class XII Mathematics, 2020', 'Mathematics', 'XII', 'Riverside Academy', 'ISC', '2020', 'Pre-board', 100, 30, 180],
  ['live-6', 'CBSE Class X Science, 2023', 'Science', 'X', 'Sample Hill School', 'CBSE', '2023', 'Half-yearly', 80, 33, 180],
  ['live-7', 'ICSE Class VIII English, 2024', 'English', 'VIII', 'Greenfield School', 'ICSE', '2024', 'Annual', 60, 14, 120],
  ['live-8', 'ICSE Class X Economics, 2021', 'Economics', 'X', 'Lakeview Institute', 'ICSE', '2021', 'Prelims', 40, 12, 90],
  ['live-9', 'ISC Class XI Commerce, 2022', 'Commerce', 'XI', 'Riverside Academy', 'ISC', '2022', 'Final', 80, 20, 180],
  ['live-10', 'ICSE Class X Geography, 2020', 'Geography', 'X', 'Sample Hill School', 'ICSE', '2020', 'Prelims', 80, 19, 120],
].map(([paper_id, title, subject, cls, school, board, year, exam, marks, question_count, time], i): HodLivePaper => ({
  paper_id: paper_id as string,
  title: title as string,
  subject: subject as string,
  cls: cls as string,
  school: school as string,
  board: board as string,
  year: year as string,
  exam: exam as string,
  marks: marks as number,
  question_count: question_count as number,
  allowed_time_minutes: time as number,
  is_published: i !== 3 && i !== 7,
  hidden_reason: i === 3 ? 'Two questions had the wrong pictures' : i === 7 ? 'A duplicate of another paper' : null,
  hidden_at: i === 3 || i === 7 ? minutesAgo(60 * 30) : null,
  hidden_by: i === 3 || i === 7 ? 'Meena Roy' : null,
  audit_paper_id: null,
  from_pipeline: false,
  waiting_students: 0,
  waiting_you: i === 4 ? 2 : 0,
  general_instructions: i % 2 === 0 ? 'Answer all questions from Section A.\nAnswer any four questions from Section B.' : null,
  incomplete_note: null,
}));

function uploadsSeed(): HodStudentUpload[] {
  const u = (id: string, status: string, over: Partial<HodStudentUpload>): HodStudentUpload => ({
    id: `u1000000-0000-4000-8000-00000000000${id}`,
    created_at: minutesAgo(60 * (Number(id) * 7)),
    school: null,
    board: null,
    cls: null,
    subject: null,
    year: null,
    exam_type: null,
    submitter_name: null,
    file_count: 1,
    file_paths: [],
    status,
    review_note: null,
    reviewed_at: null,
    reviewed_by_name: null,
    ...over,
  });
  return [
    u('1', 'pending', { school: 'Greenfield School', board: 'ICSE', cls: 'X', subject: 'Mathematics', year: '2024', exam_type: 'Prelims', submitter_name: 'Ishaan D', file_count: 2, file_paths: ['submissions/ishaan/maths-p1.pdf', 'submissions/ishaan/maths-p2.pdf'] }),
    u('2', 'pending', { school: 'Lakeview Institute', board: 'ISC', cls: 'XII', subject: 'Physics', year: '2023', exam_type: 'Pre-board', submitter_name: 'Riya S', file_paths: ['submissions/riya/physics.pdf'] }),
    u('3', 'approved', { school: 'Riverside Academy', board: 'CBSE', cls: 'X', subject: 'Science', year: '2022', submitter_name: 'Kabir M', file_paths: ['submissions/kabir/science.pdf'], reviewed_at: minutesAgo(60 * 20), reviewed_by_name: 'Meena Roy' }),
    u('4', 'rejected', { school: 'Sample Hill School', board: 'ICSE', cls: 'IX', subject: 'Biology', year: '2021', submitter_name: 'Anaya P', file_paths: ['submissions/anaya/bio.jpg'], review_note: 'The photo is too dark to read.', reviewed_at: minutesAgo(60 * 50), reviewed_by_name: 'Meena Roy' }),
  ];
}

export interface GoLiveFake {
  reset(): void;
  api: {
    deskCounts(): Promise<HodDeskCounts>;
    paperTrail(): Promise<HodTrailRow[]>;
    needsYouPapers(): Promise<HodNeedsYouPaper[]>;
    needsYouQuestions(id: string): Promise<HodNeedsQuestion[]>;
    setQuestionState(id: string, state: 'pass' | 'set_aside' | 'reopen', note?: string): Promise<string>;
    editQuestion(id: string, version: number, changes: Record<string, unknown>, note?: string): Promise<number>;
    sendBack(id: string, note: string): Promise<void>;
    sendBackCleared(id: string, note: string): Promise<{ offReady: boolean }>;
    aiRedoDecide(id: string, approve: boolean, note: string): Promise<void>;
    aiRedoList(): Promise<HodAiRedoItem[]>;
    sendToAi(id: string, reason: string): Promise<void>;
    undoSendToAi(id: string): Promise<void>;
    paperAiCounts(paperId: string): Promise<PaperAiCounts | null>;
    sendPaperToAi(paperId: string, reason: string, includeOther: boolean): Promise<PaperSendResult>;
    undoSendPaperToAi(requestId: string): Promise<void>;
    aiRedoCount(): Promise<number | null>;
    sendPaperBackToChecking(paperId: string, reason: string): Promise<{ reopened: number; toHod: number }>;
    readyPapers(): Promise<HodReadyPaper[]>;
    unqueuedCount(): Promise<number>;
    queuePaper(id: string): Promise<void>;
    unqueuedPapers(): Promise<UnqueuedPaper[] | null>;
    paperPreview(id: string): Promise<HodPreview>;
    updatePublishMeta(id: string, field: string, value: string): Promise<void>;
    approvePaper(id: string, note?: string, confirmLeftOut?: boolean): Promise<{ live_bank_paper_id: string | null; question_count: number }>;
    publishAnyway(id: string, reason: string, note?: string, confirmLeftOut?: boolean): Promise<{ live_bank_paper_id: string | null; question_count: number; overridden: string[] }>;
    overrideMarks(): Promise<OverrideMark[] | null>;
    livePapers(): Promise<HodLivePaper[]>;
    livePaperTexts(id: string): Promise<LivePaperTexts | null>;
    hidePaper(id: string, reason: string): Promise<void>;
    restorePaper(id: string): Promise<void>;
    editLivePaper(id: string, field: string, value: string | null): Promise<void>;
    studentUploads(status: UploadStatus): Promise<HodStudentUpload[]>;
    reviewUpload(id: string, decision: 'approved' | 'rejected', note?: string): Promise<void>;
    uploadFileUrl(path: string): Promise<string | null>;
    aiTrustOverall(): Promise<AiTrustOverall>;
    explainAssignment(checkerId: string, paperId: string): Promise<AssignmentExplanation>;
    figureUrl(path: string): string | null;
    unstagedPictures(id: string): Promise<StagePictureItem[] | null>;
    copyPictureToSite(item: StagePictureItem): Promise<void>;
    confirmStagedPicture(questionId: string, version: number): Promise<void>;
  };
}

export function createGoLiveFake(record: (what: string) => void, ckNames: (id: string) => string): GoLiveFake {
  let papers: FP[] = [];
  let live: HodLivePaper[] = [];
  let uploads: HodStudentUpload[] = [];
  let marks: OverrideMark[] = [];
  let metaSeq = 0;

  function seed() {
    papers = seedPapers();
    live = LIVE_SEED.map((x) => ({ ...x }));
    uploads = uploadsSeed();
    marks = [];
    metaSeq = 0;
  }
  seed();

  const real = (p: FP) => p.questions.filter((x) => x.kind === 'question');
  const isOpen = (x: FQ) => x.state === 'open';
  // A question that was passed or left out does not wait for the AI any more (20261231150500).
  const waitsForAi = (x: FQ) => (x.ai_redo_state === 'requested' || x.ai_redo_state === 'approved') && isOpen(x);
  const waitingYou = (x: FQ) => isOpen(x) && (x.pile === 'escalated' || x.pile === 'admin');

  function checksOf(p: FP): HodCheck[] {
    const rs = real(p);
    const open = rs.filter(isOpen).length;
    const aside = rs.filter((x) => x.state === 'set_aside').length;
    const unstaged = rs.filter((x) => x.state === 'passed' && x.has_picture && !x.picture_staged).length;
    const h = p.header;
    const missing = [
      !h.school && 'the school',
      !h.cls && 'the class',
      !h.subject && 'the subject',
      !h.board && 'the board',
      !h.year && 'the year',
      !h.exam && 'the exam',
      h.marks === null && 'the total marks',
      h.allowed_time_minutes === null && !h.time_not_printed && 'the time allowed',
      !h.general_instructions && !h.instructions_not_printed && 'the general instructions',
    ].filter(Boolean) as string[];
    const junk = rs.filter((x) => x.state !== 'set_aside' && x.scanner_junk);
    const cleared = rs.filter((x) => x.state === 'passed' && x.computer_cleared === true);
    return normaliseChecks([
      {
        key: 'questions_checked',
        label: CHECKS[0].label,
        ok: rs.some((x) => x.state === 'passed') && open === 0,
        detail:
          open > 0
            ? `${open} ${open === 1 ? 'question is' : 'questions are'} still open. Every question must be passed or set aside.`
            : !rs.some((x) => x.state === 'passed')
              ? 'No question is passed yet. At least one must be passed to go live.'
              : `All ${rs.length} questions are checked${cleared.length > 0 ? ` (${cleared.length} cleared by the computer)` : ''}.${aside > 0 ? ` ${aside} ${aside === 1 ? 'question is' : 'questions are'} left out. ${aside === 1 ? 'It' : 'They'} will not go live.` : ''}`,
        computer_cleared: cleared.length,
        computer_cleared_ids: cleared.map((x) => x.id),
      },
      {
        key: 'pictures_present',
        label: CHECKS[1].label,
        ok: unstaged === 0,
        detail: unstaged > 0 ? `${unstaged} ${unstaged === 1 ? 'picture is' : 'pictures are'} not on the site yet.` : 'Every picture is in place.',
      },
      {
        key: 'header_complete',
        label: CHECKS[2].label,
        ok: missing.length === 0,
        detail: missing.length ? `Missing: ${missing.join(', ')}.` : 'The paper details are complete.',
      },
      {
        key: 'scanner_junk_gone',
        label: CHECKS[3].label,
        ok: junk.length === 0,
        detail: junk.length ? `Scanner marks are left in question ${junk.map((x) => x.display_number ?? x.ord).join(', ')}.` : 'No scanner junk found.',
      },
    ]);
  }

  function stageOf(p: FP): TrailStage {
    if (p.approval === 'approved') return 'live';
    if (p.approval === 'awaiting') return 'ready';
    const rs = real(p);
    if (rs.some(waitingYou)) return 'needs_you';
    if (rs.some(isOpen)) return 'checking';
    return 'read';
  }

  function find(id: string): FP {
    const p = papers.find((x) => x.id === id);
    if (!p) throw pgError('That paper was not found.');
    return p;
  }
  function findQ(id: string): { p: FP; q: FQ } {
    for (const p of papers) {
      const x = p.questions.find((y) => y.id === id);
      if (x) return { p, q: x };
    }
    throw pgError('That question was not found.');
  }

  const toNeeds = (p: FP, x: FQ): HodNeedsQuestion => ({
    id: x.id,
    paper_id: p.id,
    ord: x.ord,
    kind: x.kind,
    parent_id: x.parent_id,
    number_path: x.display_number,
    display_number: x.display_number,
    instructions: x.instructions,
    body: x.body,
    options: [],
    options_raw: x.options,
    marks: x.marks,
    figure_path: x.figure_path,
    state: x.state,
    version: x.version,
    flag_reasons: x.flag_reasons,
    review_bucket: x.pile === 'escalated' ? 'escalated' : 'admin',
    live_bank_question_id: null,
    ai_decision: null,
    ai_review_reason: x.ai_review_reason,
    ai_redo_state: x.ai_redo_state,
    ai_redo_reason: x.ai_redo_reason,
    ai_redo_by_hod: x.ai_redo_by_hod === true,
    page: x.page,
    page_path: x.page_path,
    snippet_path: x.snippet_path,
    escalated_by: null,
    escalated_by_name: x.escalated_by_name,
    escalated_at: x.escalated_at,
    reason: x.reason,
  });

  const toPreviewQ = (x: FQ): PreviewQuestion => ({
    id: x.id,
    ord: x.ord,
    kind: x.kind,
    parent_id: x.parent_id,
    section_label: x.section_label ?? null,
    alternative_group: x.alternative_group ?? null,
    number_path: x.display_number,
    display_number: x.display_number,
    instructions: x.instructions,
    body: x.body,
    options: (x.options ?? []).map((o) => ({ label: null, text: String(o) })),
    options_raw: x.options ?? null,
    marks: x.marks,
    figure_path: x.picture_staged ? x.figure_path : null,
    figure_storage_path: x.figure_storage_path,
    has_picture: x.has_picture,
    picture_staged: x.picture_staged,
    page: x.page,
    state: x.kind === 'section_break' ? 'section' : x.state,
    version: x.version,
    review_bucket: x.pile,
    flag_reasons: x.flag_reasons,
    set_aside_reason: x.set_aside_reason,
    scanner_junk: x.scanner_junk,
    // The real preview marks these from the questions check (normalisePreview); the fake is not normalised, so mark here.
    computer_cleared: x.computer_cleared === true && x.state === 'passed',
  });

  const api: GoLiveFake['api'] = {
    async deskCounts() {
      const stages = papers.map(stageOf);
      const count = (s: TrailStage) => stages.filter((x) => x === s).length;
      const ready = papers.filter((p) => p.approval === 'awaiting');
      return {
        read: count('read'),
        checking: count('checking'),
        needs_you: count('needs_you'),
        ready: ready.length,
        ready_ok: ready.filter((p) => allChecksPass(checksOf(p))).length,
        approved: count('live'),
        needs_you_questions: papers.reduce((n, p) => n + real(p).filter(waitingYou).length, 0),
        live: live.filter((l) => l.is_published).length,
        hidden: live.filter((l) => !l.is_published).length,
        student_uploads_pending: uploads.filter((u) => u.status === 'pending').length,
      };
    },
    async paperTrail() {
      return papers.map((p) => {
        const rs = real(p);
        return {
          audit_paper_id: p.id,
          stage: stageOf(p),
          total: rs.length,
          passed: rs.filter((x) => x.state === 'passed').length,
          checking: rs.filter((x) => isOpen(x) && x.pile === 'students').length,
          needs_you: rs.filter(waitingYou).length,
          set_aside: rs.filter((x) => x.state === 'set_aside').length,
          title: p.title,
          subject: p.header.subject,
          cls: p.header.cls,
          school: p.header.school,
          is_live: p.approval === 'approved',
        };
      });
    },
    async needsYouPapers() {
      return papers
        .filter((p) => p.approval !== 'approved')
        .map((p) => {
          const rs = real(p);
          const escalated = rs.filter((x) => isOpen(x) && x.pile === 'escalated').length;
          const admin = rs.filter((x) => isOpen(x) && x.pile === 'admin').length;
          return {
            audit_paper_id: p.id,
            title: p.title,
            subject: p.header.subject,
            cls: p.header.cls,
            school: p.header.school,
            is_live: false,
            escalated,
            admin_bucket: admin,
            total: rs.length,
          };
        })
        .filter((p) => p.escalated + p.admin_bucket > 0)
        .sort((a, b) => b.escalated + b.admin_bucket - (a.escalated + a.admin_bucket));
    },
    async needsYouQuestions(id) {
      const p = find(id);
      return p.questions.filter((x) => x.kind === 'question' && waitingYou(x)).map((x) => toNeeds(p, x));
    },
    async setQuestionState(id, state, note) {
      const { p, q: x } = findQ(id);
      if (p.approval === 'approved') throw pgError('This paper is approved. Change its details from Live papers.', '55000');
      if (state === 'reopen') {
        x.state = 'open';
        x.set_aside_reason = null;
        if (x.pile === 'students') x.pile = 'admin';
        record(`reopen ${id}`);
        return 'open';
      }
      // The server's rule (hod_set_question_state): pass only for a question that came to the HOD. Since 20261126300000
      // any question of a paper waiting to go live can be left out; on any other paper the old rule holds for that too.
      const leaveOutAny = state === 'set_aside' && p.approval === 'awaiting';
      if (!leaveOutAny && x.pile === 'students' && x.state !== 'set_aside') throw pgError('This question is still with the student checkers.', '55000');
      if (state === 'set_aside') {
        if (!note || !note.trim()) throw pgError('Say why the question is set aside');
        x.state = 'set_aside';
        x.set_aside_reason = note.trim();
        record(`set aside ${id} ${note}`);
        return 'set_aside';
      }
      x.state = 'passed';
      record(`pass ${id}`);
      return 'passed';
    },
    async editQuestion(id, version, changes) {
      const { q: x } = findQ(id);
      if (x.version !== version) throw Object.assign(new Error('stale question text'), { code: '40001' });
      if (typeof changes.body === 'string') x.body = changes.body;
      if ('display_number' in changes) x.display_number = (changes.display_number as string | null) ?? null;
      if ('marks' in changes) x.marks = (changes.marks as number | null) ?? null;
      if ('options' in changes) x.options = Array.isArray(changes.options) ? (changes.options as unknown[]) : null;
      // The real hod_edit_question also takes a question's own instructions and its section heading (null clears).
      if ('instructions' in changes) x.instructions = (changes.instructions as string | null) ?? null;
      if ('section_label' in changes) x.section_label = (changes.section_label as string | null) ?? null;
      // A fixed question loses its scanner-junk mark when the junk words are gone.
      if (typeof changes.body === 'string' && !/camscanner|scanned with|scanned by/i.test(changes.body)) x.scanner_junk = false;
      x.version += 1;
      record(`edit ${id} ${JSON.stringify(changes)}`);
      return x.version;
    },
    async sendBack(id, note) {
      const { q: x } = findQ(id);
      if (x.pile !== 'escalated') throw pgError('This question was not sent up by a student.', '55000');
      if (x.state !== 'open') throw pgError(`Another HOD already ${x.state === 'passed' ? 'passed' : 'left out'} this question, so it was not sent back.`, '55000');
      x.pile = 'students';
      x.escalated_by_name = null;
      x.ai_redo_state = null;
      x.ai_redo_reason = null;
      record(`send back ${id} ${note}`);
    },
    async sendBackCleared(id, note) {
      const { p, q: x } = findQ(id);
      if (p.approval === 'approved') throw pgError('This paper is already live, so the question cannot be sent back.', '55000');
      if (!x.computer_cleared || x.state !== 'passed') {
        throw pgError('This question was not cleared by the computer, so there is nothing to send back.', '22023');
      }
      x.state = 'open';
      x.pile = 'students';
      x.computer_cleared = false;
      const offReady = p.approval === 'awaiting';
      if (offReady) {
        p.approval = 'none';
        p.queued_at = null;
      }
      record(`send back cleared ${id} ${note}`);
      return { offReady };
    },
    async aiRedoDecide(id, approve, note) {
      const { q: x } = findQ(id);
      if (x.pile !== 'escalated') throw pgError('This question is not waiting for the HOD', '22023');
      if (x.ai_redo_state !== 'requested') throw pgError('No AI redo request is waiting on this question', '22023');
      if (approve) {
        x.ai_redo_state = 'approved';
      } else {
        x.ai_redo_state = null;
        x.ai_redo_reason = null;
      }
      record(`${approve ? 'ai redo yes' : 'ai redo no'} ${id} ${note}`);
    },
    async aiRedoList() {
      const out: HodAiRedoItem[] = [];
      for (const p of papers) {
        for (const x of real(p)) {
          if (x.ai_redo_state !== 'redone' && !waitsForAi(x)) continue;
          const at = x.escalated_at ?? '2026-11-19T08:00:00Z';
          const step = (action: string, who: string | null, note: string | null) => ({ at, action, who, note, before: null, after: null, undone: false });
          out.push({
            id: x.id,
            paper_id: p.id,
            paper_title: p.title,
            ord: x.ord,
            display_number: x.display_number,
            number_path: x.display_number,
            body: x.body,
            marks: x.marks,
            state: x.ai_redo_state,
            reason: x.ai_redo_reason,
            note: null,
            asked_by_name: x.ai_redo_by_hod ? 'An HOD' : x.escalated_by_name,
            asked_by_hod: x.ai_redo_by_hod === true,
            asked_at: x.escalated_at,
            decided_by_name: null,
            decided_at: null,
            set_aside: x.state === 'set_aside',
            live_copy: false,
            trail: [
              x.ai_redo_by_hod
                ? step('hod_send_to_ai', 'An HOD', x.ai_redo_reason)
                : step('checker_ask_ai_redo', x.escalated_by_name, x.ai_redo_reason),
              ...(x.ai_redo_state !== 'requested' && !x.ai_redo_by_hod ? [step('hod_ai_redo_approve', 'An HOD', x.ai_redo_reason)] : []),
              ...(x.ai_redo_state === 'redone' ? [step('ai_redo_done', 'The AI', null)] : []),
            ],
          });
        }
      }
      return out;
    },
    // Same rules as hod_send_to_ai and its undo (20261127140000).
    async sendToAi(id, reason) {
      const { q: x } = findQ(id);
      const r = reason.trim();
      if (r.length < 5) throw pgError('Say what is wrong with this question (at least 5 characters).', '22023');
      if (r.length > 500) throw pgError('That reason is too long (500 characters at most).', '22023');
      if (x.pile === 'students' || x.state !== 'open') throw pgError('Only a question that is waiting for the HOD can be sent to the AI from here.', '55000');
      if (x.ai_redo_state === 'requested') throw pgError('A student already asked for this one. Say yes or no to their request.', '22023');
      if (x.ai_redo_state === 'approved') throw pgError('This question is already waiting for the AI.', '22023');
      x.ai_redo_undo = { pile: x.pile, state: x.ai_redo_state, reason: x.ai_redo_reason, by_hod: x.ai_redo_by_hod === true, request: null };
      x.ai_redo_state = 'approved';
      x.ai_redo_reason = r;
      x.ai_redo_by_hod = true;
      record('send to ai ' + id + ' ' + r);
    },
    async undoSendToAi(id) {
      const { q: x } = findQ(id);
      if (!x.ai_redo_undo || x.ai_redo_state !== 'approved' || x.ai_redo_undo.request) throw pgError('There is nothing of yours to undo on this question.', '55000');
      x.pile = x.ai_redo_undo.pile;
      x.ai_redo_state = x.ai_redo_undo.state;
      x.ai_redo_reason = x.ai_redo_undo.reason;
      x.ai_redo_by_hod = x.ai_redo_undo.by_hod;
      x.ai_redo_undo = undefined;
      record('undo send to ai ' + id);
    },
    async paperAiCounts(paperId) {
      const rs = real(find(paperId)).filter(isOpen);
      const free = (x: FQ) => x.ai_redo_state !== 'requested' && x.ai_redo_state !== 'approved';
      return {
        needs_you: rs.filter((x) => x.pile !== 'students' && free(x)).length,
        other: rs.filter((x) => x.pile === 'students' && free(x)).length,
        skipped: rs.filter((x) => x.pile !== 'students' && !free(x)).length,
      };
    },
    async sendPaperToAi(paperId, reason, includeOther) {
      const p = find(paperId);
      const r = reason.trim();
      if (r.length < 5) throw pgError('Say what is wrong with this paper (at least 5 characters).', '22023');
      if (r.length > 500) throw pgError('That reason is too long (500 characters at most).', '22023');
      const free = (x: FQ) => x.ai_redo_state !== 'requested' && x.ai_redo_state !== 'approved';
      const picked = real(p).filter((x) => isOpen(x) && free(x) && (x.pile !== 'students' || includeOther));
      if (picked.length === 0) throw pgError('There is no question on this paper that can be sent to the AI right now.', '55000');
      requestSeq += 1;
      const request = 'r' + requestSeq;
      let moved = 0;
      for (const x of picked) {
        x.ai_redo_undo = { pile: x.pile, state: x.ai_redo_state, reason: x.ai_redo_reason, by_hod: x.ai_redo_by_hod === true, request };
        if (x.pile === 'students') {
          x.pile = 'escalated';
          moved += 1;
        }
        x.ai_redo_state = 'approved';
        x.ai_redo_reason = 'The HOD says this problem runs through the whole paper: ' + r;
        x.ai_redo_by_hod = true;
      }
      record('send paper to ai ' + paperId + ' ' + r + (includeOther ? ' with students' : ''));
      return { request_id: request, sent: picked.length, moved_from_students: moved };
    },
    async undoSendPaperToAi(requestId) {
      const mine = papers.flatMap((p) => p.questions).filter((x) => x.ai_redo_undo?.request === requestId);
      if (mine.length === 0) throw pgError('That request could not be found.', 'P0002');
      for (const x of mine) {
        const u = x.ai_redo_undo!;
        x.pile = u.pile;
        x.ai_redo_state = u.state;
        x.ai_redo_reason = u.reason;
        x.ai_redo_by_hod = u.by_hod;
        x.ai_redo_undo = undefined;
      }
      record('undo send paper to ai ' + requestId);
    },
    async aiRedoCount() {
      return papers.flatMap((p) => real(p)).filter(waitsForAi).length;
    },
    // Same rules as hod_send_paper_back_to_checking (20261127140000).
    async sendPaperBackToChecking(id, reason) {
      const p = find(id);
      const r = reason.trim();
      if (r.length < 5) throw pgError('Say why the paper is going back to checking (at least 5 characters).', '22023');
      if (p.approval === 'approved' || p.live_id) throw pgError('This paper is already live, so it cannot be sent back to checking.', '55000');
      if (p.approval !== 'awaiting') throw pgError('This paper is not on the Ready list.', '55000');
      const passed = real(p).filter((x) => x.state === 'passed');
      if (passed.length === 0) throw pgError('This paper has no passed question to send back.', '55000');
      let toHod = 0;
      for (const x of passed) {
        x.state = 'open';
        // No checker can be shown a question whose picture is missing, so it goes to the HOD (20261231150200).
        const unseen = x.has_picture && !x.picture_staged;
        x.pile = unseen ? 'admin' : 'students';
        if (unseen) toHod++;
      }
      p.approval = 'none';
      p.queued_at = null;
      record('send back to checking ' + id + ' ' + r);
      return { reopened: passed.length, toHod };
    },
    async readyPapers() {
      return papers
        .filter((p) => p.approval === 'awaiting')
        .map((p) => {
          const checks = checksOf(p);
          const rs = real(p);
          return {
            audit_paper_id: p.id,
            title: p.title,
            subject: p.header.subject,
            cls: p.header.cls,
            school: p.header.school,
            question_count: rs.length,
            passed_count: rs.filter((x) => x.state === 'passed').length,
            left_out: rs.filter((x) => x.state === 'set_aside').length,
            checks,
            board: p.header.board,
            year: p.header.year,
            exam: p.header.exam,
            kind: p.kind,
            queued_at: p.queued_at,
            all_ok: allChecksPass(checks),
            is_live: false,
          };
        });
    },
    async unqueuedCount() {
      // Same rule as the server: not queued, nothing open, at least one passed question.
      return papers.filter((p) => p.approval === 'none' && real(p).some((x) => x.state === 'passed') && !real(p).some(isOpen)).length;
    },
    async unqueuedPapers() {
      return papers
        .filter((p) => p.approval === 'none' && real(p).some((x) => x.state === 'passed') && !real(p).some(isOpen))
        .map((p) => ({
          audit_paper_id: p.id,
          title: p.title,
          school: p.header.school ?? null,
          cls: p.header.cls ?? null,
          subject: p.header.subject ?? null,
          passed_count: real(p).filter((x) => x.state === 'passed').length,
          left_out: real(p).filter((x) => x.state === 'set_aside').length,
        }));
    },
    // Same rules as hod_queue_paper (20261127110000).
    async queuePaper(id) {
      const p = find(id);
      if (p.approval === 'awaiting') return;
      if (p.approval !== 'none') throw pgError('This paper is already live.', '55000');
      const open = real(p).filter(isOpen).length;
      if (open > 0) throw pgError(`${open} ${open === 1 ? 'question is' : 'questions are'} still open. Settle every question first.`, '55000');
      if (!real(p).some((x) => x.state === 'passed')) throw pgError('No question is passed yet. At least one must be passed.', '55000');
      p.approval = 'awaiting';
      p.queued_at = new Date().toISOString();
      record(`queue ${id}`);
    },
    async paperPreview(id) {
      const p = find(id);
      const rs = real(p);
      return {
        paper: {
          audit_paper_id: p.id,
          title: p.title,
          approval_state: p.approval === 'none' ? null : p.approval,
          kind: p.kind,
          queued_at: p.queued_at,
          live_bank_paper_id: p.live_id,
          is_live: p.approval === 'approved',
          page_count: 8,
          header: { ...p.header },
          marks_from_questions: rs.filter((x) => x.state === 'passed').reduce((n, x) => n + (x.marks ?? 0), 0),
          approval_note: null,
          leave_out_any: p.approval === 'awaiting',
        },
        questions: p.questions.map(toPreviewQ),
        counts: {
          total: rs.length,
          passed: rs.filter((x) => x.state === 'passed').length,
          open: rs.filter(isOpen).length,
          set_aside: rs.filter((x) => x.state === 'set_aside').length,
        },
        pages: [1, 2, 3].map((n) => ({ page: n, object_path: `pages/${p.id}/${n}.jpg` })),
        checks: checksOf(p),
      };
    },
    async updatePublishMeta(id, field, value) {
      const p = find(id);
      if (p.approval === 'approved') throw pgError('Change its details from Live papers.', '55000');
      const def = PUBLISH_FIELDS.find((f) => f.key === field);
      if (!def) throw pgError(`The field ${field} cannot be changed here.`);
      const problem = fieldProblem(def, value);
      if (problem) throw pgError(problem);
      const h = p.header as unknown as Record<string, unknown>;
      const v = value.trim();
      if (field === 'marks' || field === 'allowed_time_minutes') h[field] = v === '' ? null : Number(v);
      else if (field === 'is_board_paper') h[field] = v === '' ? null : v === 'true';
      else if (field === 'time_not_printed' || field === 'instructions_not_printed') {
        if (v !== 'true' && v !== 'false') throw pgError('Choose yes or no.');
        h[field] = v === 'true';
      }
      else h[field] = field === 'general_instructions' || field === 'incomplete_note' ? (value === '' ? null : value) : v === '' ? null : v;
      metaSeq++;
      record(`meta ${field}=${value}`);
    },
    async approvePaper(id, note, confirmLeftOut) {
      const p = find(id);
      if (p.approval !== 'awaiting') throw pgError('This paper is not waiting to go live.', '55000');
      const checks = checksOf(p);
      const bad = checks.filter((c) => !c.ok);
      if (bad.length > 0) {
        throw pgError(`This paper cannot go live yet. ${bad.map((c) => `${c.label}: ${c.detail}`).join(' ')}`, '55000');
      }
      const aside = real(p).filter((x) => x.state === 'set_aside').length;
      if (aside > 0 && confirmLeftOut !== true) {
        throw Object.assign(
          pgError(
            aside === 1 ? '1 question is left out of this paper. Confirm to publish it without it.' : `${aside} questions are left out of this paper. Confirm to publish it without them.`,
            'P0001',
          ),
          { details: `left_out:${aside}`, hint: 'left_out' },
        );
      }
      return publishNow(p, note, 'approve');
    },
    // Same rules as hod_publish_anyway: a reason of at least 10 characters; a failed check does not stop it, but a paper with
    // nothing passed or no school, class, subject and board still does; left-out questions still need the confirmation.
    async publishAnyway(id, reason, note, confirmLeftOut) {
      const why = reason.trim();
      if (why.length < OVERRIDE_MIN_REASON) throw pgError('Say why you are publishing with this problem (at least 10 characters).');
      if (why.length > OVERRIDE_MAX_REASON) throw pgError('That reason is too long (500 characters at most).');
      const p = find(id);
      if (p.approval !== 'awaiting') throw pgError('This paper is not waiting to go live.', '55000');
      const failed = checksOf(p).filter((c) => !c.ok);
      if (real(p).filter((x) => x.state === 'passed').length === 0) {
        throw pgError('Publish anyway cannot skip this: no question is passed yet, so there would be nothing to show.', '55000');
      }
      const missing = (['school', 'cls', 'subject', 'board'] as const).filter((k) => !p.header[k]).map((k) => (k === 'cls' ? 'class' : k));
      if (missing.length > 0) {
        throw pgError(`Publish anyway cannot skip this: the live paper needs a school, class, subject and board. Missing: ${missing.join(', ')}.`, '55000');
      }
      const aside = real(p).filter((x) => x.state === 'set_aside').length;
      if (aside > 0 && confirmLeftOut !== true) {
        throw Object.assign(
          pgError(
            aside === 1 ? '1 question is left out of this paper. Confirm to publish it without it.' : `${aside} questions are left out of this paper. Confirm to publish it without them.`,
            'P0001',
          ),
          { details: `left_out:${aside}`, hint: 'left_out' },
        );
      }
      const out = publishNow(p, note, 'approve anyway');
      if (failed.length > 0) {
        marks.push({
          audit_paper_id: p.id,
          live_bank_paper_id: out.live_bank_paper_id,
          at: new Date().toISOString(),
          by_name: 'You',
          reason: why,
          skipped: failed.map((c) => c.label),
        });
        record(`override ${id} ${why}`);
      }
      return { ...out, overridden: failed.map((c) => c.key) };
    },
    async overrideMarks() {
      return marks.map((m) => ({ ...m, skipped: [...m.skipped] }));
    },
    async livePapers() {
      // Like hod_live_papers, the list leaves the two long texts out; livePaperTexts reads them.
      return live.map((l) => ({ ...l, general_instructions: null, incomplete_note: null }));
    },
    async livePaperTexts(id) {
      const l = live.find((x) => x.paper_id === id);
      return l?.is_published ? { general_instructions: l.general_instructions, incomplete_note: l.incomplete_note } : null;
    },
    async hidePaper(id, reason) {
      const l = live.find((x) => x.paper_id === id);
      if (!l) throw pgError('That paper was not found.');
      if (!reason.trim()) throw pgError('Say why the paper is being hidden.');
      if (!l.is_published) throw pgError('This paper is already hidden.', '55000');
      l.is_published = false;
      l.hidden_reason = reason.trim();
      l.hidden_at = new Date().toISOString();
      l.hidden_by = 'You';
      record(`hide ${id}`);
    },
    async restorePaper(id) {
      const l = live.find((x) => x.paper_id === id);
      if (!l) throw pgError('That paper was not found.');
      if (l.is_published) throw pgError('This paper is already live.', '55000');
      l.is_published = true;
      l.hidden_reason = null;
      l.hidden_at = null;
      l.hidden_by = null;
      record(`restore ${id}`);
    },
    async editLivePaper(id, field, value) {
      const l = live.find((x) => x.paper_id === id);
      if (!l) throw pgError('That paper was not found.');
      const def = LIVE_FIELDS.find((f) => f.key === field);
      if (!def) throw pgError(`Field ${field} is not editable through this function`);
      const problem = fieldProblem(def, value ?? '');
      if (problem) throw pgError(problem);
      const r = l as unknown as Record<string, unknown>;
      r[field] = field === 'marks' || field === 'allowed_time_minutes' ? (value === null ? null : Number(value)) : value;
      record(`edit live ${id} ${field}`);
    },
    async studentUploads(status) {
      return uploads.filter((u) => status === 'all' || u.status === status).map((u) => ({ ...u }));
    },
    async reviewUpload(id, decision, note) {
      const u = uploads.find((x) => x.id === id);
      if (!u) throw pgError('That upload was not found.');
      if (u.status !== 'pending') throw pgError(`This upload has already been ${u.status}.`, '55000');
      if (decision === 'rejected' && !(note ?? '').trim()) throw pgError('Say why it is rejected.');
      u.status = decision;
      u.review_note = note?.trim() ? note.trim() : null;
      u.reviewed_at = new Date().toISOString();
      u.reviewed_by_name = 'You';
      record(`upload ${decision} ${id}`);
    },
    async uploadFileUrl(path) {
      return dummyPageDataUrl(`pages/${path.length}/1.jpg`);
    },
    async aiTrustOverall() {
      return { checks_done: 34, agreed: 31, changed: 3, threshold: 100, reached: false, agreement_rate: 31 / 34 };
    },
    async explainAssignment(checkerId, paperId) {
      const who = ckNames(checkerId);
      if (paperId === GL.history) {
        return {
          eligible: true,
          score: 80,
          summary: `${who} is a good fit for this paper.`,
          reasons: [
            { key: 'subject', ok: true, text: 'History is one of their preferred subjects.' },
            { key: 'grade', ok: true, text: 'Class X is within two classes of theirs.' },
            { key: 'board', ok: true, text: 'The board matches theirs.' },
            { key: 'school', ok: null, text: 'Their school is not the paper\'s school.' },
            { key: 'load', ok: true, text: 'They hold only a few papers right now.' },
          ],
        };
      }
      return {
        eligible: true,
        score: 35,
        summary: `${who} can take this paper, though it is not a perfect match.`,
        reasons: [
          { key: 'subject', ok: false, text: 'This subject is not one they asked for.' },
          { key: 'grade', ok: true, text: 'The class is within their range.' },
          { key: 'board', ok: null, text: 'The paper\'s board is not recorded.' },
          { key: 'load', ok: true, text: 'They hold fewer papers than most.' },
        ],
      };
    },
    figureUrl(path) {
      return dummyPictureDataUrl(path);
    },
    // Getting a ready picture onto the site by itself: the same three steps as the real desk (list, copy, confirm).
    async unstagedPictures(id) {
      const p = find(id);
      return real(p)
        .filter((x) => x.state === 'passed' && x.has_picture && !x.picture_staged)
        .map((x) => ({
          question_id: x.id,
          question_version: x.version,
          from_path: `${p.id}/${x.id}.png`,
          to_path: `staged/${p.id}/${x.id}_1.png`,
          is_first: true,
        }));
    },
    async copyPictureToSite(item) {
      record(`copy ${item.to_path}`);
    },
    async confirmStagedPicture(questionId, version) {
      const { q } = findQ(questionId);
      if (q.version !== version) throw pgError('Someone changed this question while you had it open, so nothing was saved. It has been refreshed.', '40001');
      q.picture_staged = true;
      record(`staged ${questionId}`);
    },
  };

  /** The publish itself, shared by the normal button and Publish anyway: the paper goes live with its passed questions. */
  function publishNow(p: FP, note: string | undefined, label: string): { live_bank_paper_id: string | null; question_count: number } {
    p.approval = 'approved';
    p.live_id = `live-${100 + live.length}`;
    const passed = real(p).filter((x) => x.state === 'passed');
    live.unshift({
      paper_id: p.live_id,
      title: p.title,
      subject: p.header.subject,
      cls: p.header.cls,
      school: p.header.school,
      board: p.header.board,
      year: p.header.year,
      exam: p.header.exam,
      marks: p.header.marks,
      question_count: passed.length,
      allowed_time_minutes: p.header.allowed_time_minutes,
      is_published: true,
      hidden_reason: null,
      hidden_at: null,
      hidden_by: null,
      audit_paper_id: p.id,
      from_pipeline: true,
      waiting_students: 0,
      waiting_you: 0,
      general_instructions: p.header.general_instructions,
      incomplete_note: p.header.incomplete_note,
    });
    record(`${label} ${p.id} ${note ?? ''}`);
    return { live_bank_paper_id: p.live_id, question_count: passed.length };
  }

  return { api, reset: seed };
}
