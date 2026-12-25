import { loadBrowseList } from '@/lib/browse-list';
import { preloadPage } from '@/lib/lazy-page';
import { pageForRoute } from '@/lib/page-for-route';
import { queryClient } from '@/lib/query-client';
import { loadPaper, loadPaperIndex, loadPaperQuestions } from '@/lib/question-bank';
import { teacherProfileQuery } from '@/lib/teacher-profile-query';

/* The first page of a visit, when the browser was sent a ready-made copy of it (scripts/prerender.ts).

   The copy stays on screen while this gets what the real page needs, so the reader goes from the words to the working
   page in one step. Before, the app drew itself at once: the words gave way to a top bar over an empty or grey page,
   which filled a second or two later (slow phone, 24 Dec 2026: home 4.3 s to 3.3 s, past papers 3.6 s to 2.9 s).

   Neither wait is open-ended: after CODE_WAIT_MS the app draws whatever it has, as it always did. */

export const CODE_WAIT_MS = 2500;
/** How much longer than the code a teacher's or a paper's own facts may take. */
export const DATA_WAIT_MS = 1000;
/** Drawing keeps a slow phone busy for about a second, and a question asked just before it only leaves afterwards (the
 *  database client looks up the session first, which takes a few turns). This lets the questions go out before. */
const LET_THEM_LEAVE_MS = 50;

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A visitor who is, or is just about to be, signed in: which questions they may read is not known yet. */
function maybeSignedIn(): boolean {
  if (/[?&#](code|access_token)=/.test(window.location.search + window.location.hash)) return true;
  try {
    return Object.keys(localStorage).some((key) => key.startsWith('sb-') && key.includes('auth-token'));
  } catch {
    return false;
  }
}

async function askForPaper(id: string): Promise<void> {
  const row = await loadPaper(id);
  if (row && !row.needsReview && !maybeSignedIn()) await loadPaperQuestions(id, false);
}

/** The teacher or paper an address names. Null for an address that cannot be read (a lone % sign): the page says so. */
function lastPart(path: string): string | null {
  try {
    return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
  } catch {
    return null;
  }
}

/** Starts the reads the page opens with. Returns the ones worth holding the first draw for. */
function askEarly(page: string, path: string): Promise<unknown> | null {
  const last = lastPart(path);
  if (last === null) return null;
  if (page === 'TeacherProfile') return queryClient.prefetchQuery(teacherProfileQuery(last));
  if (page === 'BankPaper') return askForPaper(last);
  // These draw themselves while their lists arrive, so nothing waits for them.
  if (page === 'Browse' && !window.location.search) void loadBrowseList().catch(() => {});
  if (page === 'PastPapers' || page === 'SchoolPage') void loadPaperIndex().catch(() => {});
  return null;
}

/** Resolves when the page at this address can be drawn whole, or when it has waited long enough. Never rejects. */
export async function firstPageReady(pathname: string): Promise<void> {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const page = pageForRoute(path);
  if (!page) return;
  // A failure here is not shown here: the page asks again when it is drawn, and it has the message and the Retry.
  const facts = askEarly(page, path)?.catch(() => {});
  const code = preloadPage(page)
    .then(beforeFirstDraw)
    .then((asked) => (asked ? pause(LET_THEM_LEAVE_MS) : undefined))
    .catch(() => {});
  await Promise.race([code, pause(CODE_WAIT_MS)]);
  if (facts) await Promise.race([facts, pause(DATA_WAIT_MS)]);
}

/** What a page file may offer beside the page itself. */
interface PageModule {
  firstAddress?: (pathname: string, search: string) => string | null;
  firstReads?: (search: string) => void;
}

/** A subject, board or area page is the teacher list with its filter in the address. Put it there before the first draw:
 *  added by the page itself it cost a second one, with nothing on screen in between. Then send the page's first
 *  questions, so they are answered while the phone draws instead of after it. */
function beforeFirstDraw(module: unknown): boolean {
  const page = (module ?? {}) as PageModule;
  const next = page.firstAddress?.(window.location.pathname, window.location.search);
  if (next) window.history.replaceState(window.history.state, '', next + window.location.hash);
  page.firstReads?.(window.location.search);
  return Boolean(page.firstReads);
}
