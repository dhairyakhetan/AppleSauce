/* Fetch a route's JavaScript before the click, not after it.

   Every page in this app is a lazy chunk, so the first visit to a route pays
   for downloading and parsing it while the reader stares at a spinner —
   measured at ~190ms of the ~630ms it took to open Browse from Home. The
   pointer arrives at a link a good few hundred milliseconds before the click
   does, which is enough time to have the chunk already in memory.

   Deliberately modest about it:
   - only same-origin, in-app hrefs
   - each route imported at most once (the browser caches the module anyway,
     but this avoids the repeated promise churn on a link the pointer crosses
     several times)
   - nothing prefetches on a slow or metered connection, where speculative
     downloads cost the reader real money
   - `pointerenter` and `touchstart`, so it covers mouse and touch alike */

/** A page's name in App.tsx's lazyPage list. */
type PageName = string;
/** Warms the FIRST query a route's chunk will run, not just the chunk itself
 *  (P1-6) — see warmBrowseTeachersList/warmPastPapersBank below. Fire-and-
 *  forget: never throws, never awaited by the caller. */
type DataWarmer = () => void;

/* Paths are matched longest-first, so '/past-papers/results' wins over
   '/past-papers'. Keep in step with the lazy imports in App.tsx — a missing
   entry costs nothing but the prefetch. */
const ROUTES: [string, PageName, DataWarmer?][] = [
  ['/all-tuition-teachers-in-kolkata', 'Browse', () => warmBrowseTeachersList()],
  ['/past-papers/results', 'PaperResults'],
  ['/past-papers', 'PastPapers', () => warmPastPapersBank()],
  ['/past-papers/', 'BankPaper'],
  ['/submit-a-paper', 'SubmitPaper'],
  ['/tuition-teachers/', 'TeacherProfile'],
  ['/recommend-teacher', 'RecommendTeacher'],
  ['/auth', 'Auth'],
  ['/about', 'About'],
  ['/help', 'Help'],
  ['/contact', 'Contact'],
  ['/join', 'Join'],
  ['/faq', 'FAQ'],
  /* Added — every one of these is a real, commonly-hovered nav/footer/card
     destination that was silently missing from this table (a missing entry
     costs nothing but the prefetch, so nothing broke; it just meant these
     routes never got the warm-chunk treatment the rest of the app has had
     since this file was written). */
  ['/account', 'Account'],
  ['/dashboard/teacher', 'TeacherDashboard'],
  ['/subjects', 'SubjectsPage'],
  ['/schools', 'SchoolsPage'],
  ['/school/', 'SchoolPage'],
  ['/blog/', 'BlogPost'],
  ['/blog', 'Blog'],
  ['/select-role', 'SelectRole'],
  ['/teacher-terms-agreement', 'TeacherTermsAgreement'],
  ['/signup-success', 'SignUpSuccess'],
];

/* The ~30 subject and 5 board landing pages (`/maths-tuition-teachers-in-
   kolkata`, `/icse-tuition-teachers-in-kolkata`, ...) all share one suffix
   but no common prefix, so they can't join the table above without listing
   every slug — duplicating App.tsx's route list a second time, which is
   exactly the staleness risk this file's own top comment warns about ("keep
   in step with the lazy imports"). A suffix rule needs only the 5 board
   slugs (subject is the default), so it stays correct as subjects are added
   without ever being touched again. */
const BOARD_SLUGS = new Set([
  'cbse-ncert', 'icse', 'igcse', 'international-board', 'state-board',
]);

/* Home, matched exactly: as a prefix, '/' would match every address. */
const HOME: [string, PageName] = ['/', 'Index'];

function subjectOrBoardImport(pathname: string): [string, PageName] | null {
  const m = /^\/([a-z-]+)-tuition-teachers-in-kolkata\/?$/.exec(pathname);
  if (!m || m[1] === 'all') return null; // '/all-...' is Browse, already in ROUTES
  return BOARD_SLUGS.has(m[1])
    ? ['board-page', 'BoardPage']
    : ['subject-page', 'SubjectPage'];
}

import { isSafeRedirect } from '@/lib/safe-redirect';
import { isMeteredConnection } from '@/lib/net-conditions';
import { loadBrowseList } from '@/lib/browse-list';
import { preloadPage } from '@/lib/lazy-page';
import { loadPaperIndex } from '@/lib/question-bank';

/** The unfiltered teacher list, the one most visits to it open with (a hover carries no filter). Browse finds it kept,
 *  or joins the request already on its way (lib/browse-list.ts). */
function warmBrowseTeachersList(): void {
  void loadBrowseList().catch(() => {});
}

/** loadPaperIndex() memoises its own result module-wide (question-bank.ts),
 *  independent of whatever react-query key a caller uses — so warming it here
 *  means PastPapers.tsx's own `bankQuery` (queryKey ['past-papers','bank'])
 *  gets the already-resolved promise instead of starting the fetch itself.
 *  This is the heaviest of PastPapers' four queries (the whole bank index),
 *  and the only one safe to duplicate here without re-implementing the
 *  landing query's own Promise.all of five Supabase calls a second time in a
 *  file this far from where they're defined. */
function warmPastPapersBank(): void {
  void loadPaperIndex().catch(() => {});
}

const done = new Set<string>();

/** Warms the chunk behind a pathname. Safe to call as often as you like. */
export function prefetchRoute(pathname: string): void {
  if (isMeteredConnection()) return;
  const staticMatch = ROUTES
    .filter(([prefix]) => pathname === prefix || pathname.startsWith(prefix))
    .sort((a, b) => b[0].length - a[0].length)[0];
  const match = pathname === '/' ? HOME : staticMatch ?? subjectOrBoardImport(pathname);
  if (!match) return;
  const [key, page, warmData] = match;
  if (done.has(key)) return;
  done.add(key);
  void preloadPage(page).catch(() => { done.delete(key); });
  warmData?.();
}

/** One delegated listener for the whole app; returns its own cleanup. */
export function installRoutePrefetch(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onIntent = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!el) return;
    const href = el.getAttribute('href');
    /* Same parser-backed check the auth redirects use. Not exploitable here
       today -- prefetchRoute maps a path to a lazy import rather than fetching
       an arbitrary origin -- but teacher bios render sanitised HTML that can
       contain anchors, so this listener does see attacker-influenced hrefs and
       should not rely on the mapping staying harmless. */
    if (!isSafeRedirect(href)) return;
    if (el.target && el.target !== '_self') return;
    prefetchRoute(href.split('?')[0].split('#')[0]);
  };

  window.addEventListener('pointerenter', onIntent, { capture: true, passive: true });
  window.addEventListener('touchstart', onIntent, { capture: true, passive: true });
  return () => {
    window.removeEventListener('pointerenter', onIntent, { capture: true });
    window.removeEventListener('touchstart', onIntent, { capture: true });
  };
}
