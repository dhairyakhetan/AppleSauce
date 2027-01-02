import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { BentoPanel, BentoStack } from '@/components/layout/PageContainer';
import { ApproveQuestions } from '@/components/games/ApproveQuestions';
import { Chapters } from '@/components/games/Chapters';
import { btn, useEdgeFade, useEnter, useLatch, useSmoothLayout } from '@/components/games/helpers';
import { LoadFailed, SlidingPill } from '@/components/games/shared';
import { Team } from '@/components/games/Team';
import { TryGames } from '@/components/games/TryGames';
import { WriteQuestions } from '@/components/games/WriteQuestions';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popup } from '@/components/games/Popup';
import { UndoBar } from '@/components/games/Undo';
import { ToastBar } from '@/components/games/Toast';
import { TeamNews } from '@/components/updates/TeamNews';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useAuth } from '@/lib/auth-context';
import { isDummyMode } from '@/lib/dummy-mode';
import { realGamesApi, type GamesApi } from '@/lib/games/api';
import type { GamesRole, ListChapter, RoleCheck } from '@/lib/games/rows';
import { PREVIEW_TOOLS } from '@/lib/preview-tools';
import { cn } from '@/lib/utils';

/* /games: the games team's pages. People on the team write questions for the revision games, HoDs approve them, and
   everyone on the team can try the games made from the approved ones. Admins manage who is on the team.

     /games           Approve questions for HoDs and admins; Write questions for members
     /games/write     Write questions   everyone on the team
     /games/approve   Approve questions HoDs and admins
     /games/play      Try the games     everyone on the team
     /games/team      Team              admins manage it; HoDs see what each person has decided
     /games/chapters  Chapters          admins: the list of chapters and topics questions can be written for

   Only people on the team's list get in (the `games` schema decides, on every call). Everyone else gets a polite
   "not for you" page, and the account menu never shows them the link. A part stays mounted once opened, so the text in
   Write questions survives a trip to another part.

   In a test build with dummy mode on, the same page runs against an in-memory fake with no sign-in
   (src/dummy/GamesDummy.tsx). */

const DummyGames = PREVIEW_TOOLS ? lazy(() => import('@/dummy/GamesDummy')) : null;

export default function Games() {
  if (DummyGames && isDummyMode()) {
    return (
      <Suspense fallback={null}>
        <DummyGames />
      </Suspense>
    );
  }
  return <GamesPage api={realGamesApi} />;
}

type Part = 'write' | 'approve' | 'play' | 'team' | 'chapters';
/* Approving is the main job: /games opens Approve questions for HoDs and admins, who see it first in the tabs; people who can
   only write (members) land on Write questions at /games. Write questions has its own address, /games/write, for everyone;
   /games/approve keeps working. */
const GAMES_PARTS: { key: Part; path: string; label: string; may: (r: GamesRole) => boolean }[] = [
  { key: 'approve', path: '/games', label: 'Approve questions', may: () => true },
  { key: 'write', path: '/games/write', label: 'Write questions', may: () => true },
  { key: 'play', path: '/games/play', label: 'Try the games', may: () => true },
  { key: 'team', path: '/games/team', label: 'Team', may: (r) => r === 'admin' || r === 'hod' },
  { key: 'chapters', path: '/games/chapters', label: 'Chapters', may: (r) => r === 'admin' },
];

/** The part an address is for: 'home' for /games itself (which part that is depends on who you are), null for an address under /games that isn't one. */
function partOf(pathname: string): Part | 'home' | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (p === '/games') return 'home';
  if (p === '/games/approve') return 'approve';
  return GAMES_PARTS.find((x) => x.path === p)?.key ?? null;
}

function Shell({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  return (
    <BentoStack className="min-h-screen bg-muted">
      <BentoPanel fill="card" edge="top" className="mx-auto w-full max-w-6xl">
        {banner}
        {children}
      </BentoPanel>
    </BentoStack>
  );
}

function NotForYou({ banner, title, children }: { banner?: ReactNode; title: string; children: ReactNode }) {
  return (
    <Shell banner={banner}>
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-balance text-xl font-semibold text-foreground">{title}</h1>
        <div className="mt-2 text-[14px] text-warm-secondary">{children}</div>
      </div>
    </Shell>
  );
}

export function GamesPage({ api, dummy = false, banner, me }: {
  api: GamesApi;
  dummy?: boolean;
  banner?: ReactNode;
  /** Dummy mode has no sign-in, so who "you" are is given here. */
  me?: { name: string; email: string };
}) {
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const urlPart = partOf(pathname);
  const email = dummy ? me?.email ?? '' : user?.email ?? '';

  const [role, setRole] = useState<{ role?: RoleCheck; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  // by the account's id, not the user object: a refreshed sign-in is a new object, and asking again would blank the page
  const uid = user?.id ?? null;
  useEffect(() => {
    if (!dummy) {
      if (authLoading) return;
      if (!uid) {
        navigate('/auth?redirect=' + encodeURIComponent(pathname));
        return;
      }
    }
    let cancelled = false;
    api.myRole().then((r) => { if (!cancelled) setRole({ role: r }); }, (e: Error) => { if (!cancelled) setRole({ error: e.message }); });
    return () => { cancelled = true; };
    // the role is asked once per visit (and on "Try again"), not on every move between parts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, authLoading, api, dummy, attempt]);
  /** Whether this person is the moderator (the one admin the database marks as such): the only one who can drop question files. */
  const [moderator, setModerator] = useState(false);
  useEffect(() => {
    setModerator(false);
    if (role.role !== 'admin') return;
    if (dummy) { setModerator(true); return; } // dummy mode: the made-up admin stands in for the moderator
    if (!email) return;
    let current = true;
    api.loadPeople().then((list) => { if (current) setModerator(list.some((p) => p.moderator && p.email === email.toLowerCase())); }, () => {});
    return () => { current = false; };
  }, [api, role.role, email, dummy]);
  /** On the team (their role), not on it (null), or signed in with a password, which doesn't prove the email. */
  const reauth = role.role === 'reauth';
  const r: GamesRole | null | undefined = role.role === 'reauth' ? null : role.role;
  /** Which part is open: /games itself is Approve questions for everyone on the team (Get questions is the main thing). */
  const part: Part | null = urlPart === 'home' ? 'approve' : urlPart;

  // the fixed list of chapters and topics, for Write questions
  const [catalog, setCatalog] = useState<{ list?: ListChapter[]; error?: string }>({});
  const [catalogTry, setCatalogTry] = useState(0);
  useEffect(() => {
    if (!r) return;
    let current = true;
    setCatalog((c) => (c.error ? {} : c));
    api.loadCatalog().then((list) => { if (current) setCatalog({ list }); }, (e: Error) => { if (current) setCatalog({ error: e.message }); });
    return () => { current = false; };
  }, [api, r, catalogTry]);

  // a send can add topics to a chapter whose topics are open
  const sent = useCallback(() => { setCatalogTry((n) => n + 1); }, []);

  /*
   * Question files dropped on Write questions live only there. Leaving it (a tab, or any link that goes elsewhere) asks first, and the
   * files are removed once it is left, so they have to be dropped again. A drop on any other part does nothing (Write is hidden then).
   */
  const [fileCount, setFileCount] = useState(0);
  const [discard, setDiscard] = useState(0);
  /** Where the person was heading and how many files they would lose (kept, so the words stay while the box closes). */
  const [leaving, setLeaving] = useState<{ to: string; n: number } | null>(null);
  const said = useLatch(leaving);
  const lost = useRef(0);
  lost.current = fileCount;
  useEffect(() => {
    if (!fileCount || part !== 'write') return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.origin !== location.origin || a.pathname === pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving({ to: a.pathname + a.search + a.hash, n: lost.current });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [fileCount, part, pathname]);
  // left some other way (the back button): the files go all the same
  useEffect(() => { if (fileCount && part !== 'write') setDiscard((n) => n + 1); }, [fileCount, part]);

  // a part stays mounted once opened
  const [opened, setOpened] = useState<Set<Part>>(new Set());
  const here = part && r && GAMES_PARTS.find((x) => x.key === part)!.may(r) ? part : null;
  /** The parts row scrolls sideways on a phone: keep the part on screen in view (sideways only, the page never moves). */
  const partsRow = useRef<HTMLElement>(null);
  // on a phone the row scrolls sideways and fades at an edge with more beyond it, like the game tabs
  const partsFade = useEdgeFade(partsRow);
  useEffect(() => {
    const row = partsRow.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [here]);
  useEffect(() => { if (here) setOpened((o) => (o.has(here) ? o : new Set(o).add(here))); }, [here]);
  // the tabs' highlight glides to the part chosen, and the part fades and rises in (kept mounted, so nothing in it is lost)
  const partBox = useRef<HTMLDivElement>(null);
  useEnter(partBox, here ?? '');
  // and when its height changes, what is below the change slides to its new place instead of jumping (the part's own
  // element, set once it is on the page: a part opened for the first time appears a moment after `here` changes)
  const [partEl, setPartEl] = useState<HTMLDivElement | null>(null);
  useSmoothLayout(partEl);
  const attachPart = useCallback((el: HTMLDivElement | null) => { partBox.current = el; setPartEl(el); }, []);

  const label = GAMES_PARTS.find((x) => x.key === part)?.label ?? 'Games team';
  usePageMeta(`${label} | Games team | Shikshaq`, 'The games team writes, checks and approves questions for the revision games.');

  if (!part) return <Navigate to="/games" replace />;

  if (role.error) {
    return (
      <Shell banner={banner}>
        <div className="mx-auto max-w-lg py-16">
          <LoadFailed what="Your access to the games team" error={role.error} onRetry={() => { setRole({}); setAttempt((n) => n + 1); }} />
        </div>
      </Shell>
    );
  }
  if ((!dummy && authLoading) || r === undefined) {
    return (
      <Shell banner={banner}>
        <div className="h-40 animate-pulse rounded-2xl bg-muted" role="status" aria-label="Loading the games team" />
      </Shell>
    );
  }
  if (reauth) {
    return (
      <NotForYou banner={banner} title="Sign in with Google to open the games team">
        <p>You signed in with a password, which doesn't count here.</p>
        {dummy ? <p className="mt-3">In dummy mode, switch who you are in the bar above.</p> : (
          <button type="button" className={btn('dark', 'mt-5')}
            onClick={async () => { await signOut(); navigate('/auth?redirect=' + encodeURIComponent(pathname)); }}>
            Sign out, then sign in with Google
          </button>
        )}
      </NotForYou>
    );
  }
  if (r === null) {
    return (
      <NotForYou banner={banner} title="This page is for the games team">
        <p>Ask a games admin to add {email ? <b className="text-foreground">{email}</b> : 'your Google email'}.</p>
        <Link to="/" className={btn('quiet', 'mt-5')}>Back to the site</Link>
      </NotForYou>
    );
  }
  if (!here) {
    return (
      <NotForYou banner={banner} title={part === 'team' || part === 'chapters' ? 'This part is for games admins' : 'This part is for HoDs and admins'}>
        <Link to="/games/write" className={btn('quiet', 'mt-3')}>Go to Write questions</Link>
      </NotForYou>
    );
  }

  const parts: Record<Part, () => ReactNode> = {
    write: () => <WriteQuestions api={api} canAttach={moderator} active={here === 'write'} onFilesChange={setFileCount} discard={discard} onSent={sent} catalog={catalog} onRetryCatalog={() => setCatalogTry((n) => n + 1)} />,
    approve: () => <ApproveQuestions api={api} canDownload={r === 'admin'} canSeeAll={r === 'admin'} catalog={catalog.list} active={here === 'approve'} />,
    play: () => <TryGames api={api} active={here === 'play'} />,
    team: () => <Team api={api} me={email} canManage={r === 'admin'} active={here === 'team'} />,
    chapters: () => <Chapters api={api} onChanged={() => setCatalogTry((n) => n + 1)} />,
  };

  return (
    <Shell banner={banner}>
      <TeamNews team="games" />
      {/* the page is named once: "Games team" as the title, and the part as the chosen tab (the heading says it to a screen reader) */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 border-b border-border">
        <h1 className="pb-1 text-lg font-semibold text-foreground sm:pb-2.5">Games team<span className="sr-only">: {label}</span></h1>
        {/* the parts are text tabs with a line under the chosen one, unlike the pill tabs inside a part; one row on every
            screen: on a phone it scrolls sideways, with the part on screen kept in view */}
        <nav aria-label="Games team" ref={partsRow} style={partsFade.style} className="relative -mb-px flex max-w-full items-center overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {here && <SlidingPill active={here} line className="rounded-full bg-foreground" />}
          {GAMES_PARTS.filter((x) => x.may(r)).map((x) => {
            return (
              <Link key={x.key} to={x.path} aria-current={x.key === here ? 'page' : undefined} data-pill={x.key}
                className={cn('relative z-[1] flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
                  x.key === here ? 'text-foreground' : 'text-warm-secondary hover:text-foreground')}>
                {x.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {[...opened].map((k) => (
        <div key={k} ref={k === here ? attachPart : undefined} hidden={k !== here}>{parts[k]()}</div>
      ))}

      <Dialog open={leaving !== null} onOpenChange={(o) => { if (!o) setLeaving(null); }}>
        <Popup from="slide" className="max-w-md rounded-2xl bg-card">
          <DialogTitle className="pr-8">Do you want to close this page?</DialogTitle>
          <DialogDescription>
            You dropped {said?.n === 1 ? '1 file' : `${said?.n ?? 0} files`} on Write questions. If you leave, {said?.n === 1 ? 'it is' : 'they are'} removed and you will need to drop {said?.n === 1 ? 'it' : 'them'} again.
          </DialogDescription>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button type="button" className={btn('brand', 'w-full sm:w-auto')} onClick={() => setLeaving(null)}>Stay on this page</button>
            <button type="button" className={btn('quiet', 'w-full sm:w-auto sm:mr-auto')} onClick={() => { const to = leaving?.to; setLeaving(null); if (to) navigate(to); }}>Leave and remove the files</button>
          </div>
        </Popup>
      </Dialog>
      <UndoBar />
      <ToastBar />
    </Shell>
  );
}
