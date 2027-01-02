/* The Updates page (/updates) and the one line of news at the top of the staff screens.

   Owner, 30 Nov 2026: every pull request that reaches `main` adds one entry to
   src/content/site-updates.ts, so the people who are not in touch with the owner
   every day can see what changed, how it works and where to find it. The rule is
   in CLAUDE.md ("Updates page").

   This file holds the shape of an entry and the pure rules: who may see an entry
   and which one a staff screen names. No React, so the tests run in node.

   Visibility is display only, never a secret: the entries ship in the bundle like
   any other copy. An entry about a staff screen is hidden from the public because
   it means nothing to a parent, not because it is private. Never put anything in
   an entry that would matter if a stranger read it. */

/** Who an entry is shown to.
 *  - everyone: every visitor, signed in or not.
 *  - team: anyone on a staff team (paper checkers, HODs, admins, teacher reviewers, the games team).
 *  - hod: HODs and admins (is_hod() is true for an admin). */
export type UpdateAudience = 'everyone' | 'team' | 'hod';

/** Which part of the site an entry is about. Drives the filter chips and the colour. */
export type UpdateArea = 'papers' | 'checker' | 'hod' | 'games' | 'teachers' | 'site';

/** The drawn mini-mockup beside a feature. No screenshots: these are drawn in code, so they
 *  cost no picture storage and never go stale in a way that looks broken.
 *  - list: a list of rows, one highlighted, with a button on it.
 *  - dialog: a pop-up over a dimmed screen, with a main button.
 *  - phone: a phone screen (the checker works on phones).
 *  - game: a grid of letter tiles (the revision games).
 *  - checklist: items that tick themselves one by one.
 *  - editor: a box that types its first line, then a button. */
export type UpdateMockupKind = 'list' | 'dialog' | 'phone' | 'game' | 'checklist' | 'editor';

export interface UpdateMockup {
  kind: UpdateMockupKind;
  /** The small title drawn at the top of the mockup, e.g. "Ready to go live". */
  title: string;
  /** 2 to 5 short lines the mockup draws (rows, ticks, typed text). Keep each under ~40 characters. */
  lines: string[];
  /** The label on the drawn button, e.g. "Publish". */
  action?: string;
}

export interface UpdateFeature {
  /** A short name, e.g. "Send to AI". */
  title: string;
  /** One or two plain sentences: what it is and why it helps. */
  body: string;
  /** How to use it, as 2 to 4 short steps. */
  steps: string[];
  /** Where it lives, in words, e.g. "HOD desk, Needs you tab, on any question". */
  where: string;
  /** A button that takes the reader there. Leave out when there is no single page to open. */
  cta?: { label: string; to: string };
  mockup: UpdateMockup;
}

export interface SiteUpdate {
  /** Unique and stable, e.g. "pr-160". Used for the "seen" memory, so never change one. */
  id: string;
  /** The pull request number on kushalsethia/Shikshaq, when there is one. */
  pr?: number;
  /** The day it went live, YYYY-MM-DD. */
  date: string;
  /** A plain headline, e.g. "Games: smoother writing and a demo mode". */
  title: string;
  /** One or two sentences for the card. */
  summary: string;
  area: UpdateArea;
  audience: UpdateAudience;
  /** The new things, each with its own how-to and mockup. May be empty for a fixes-only update. */
  features: UpdateFeature[];
  /** What was broken and is now fixed, one plain sentence each ("X used to happen. Now Y."). */
  fixes: string[];
  /** True to name this update's first feature in the one line of news at the top of its own team's screen (`area`:
   *  checker, hod or games). Use it for something that team will want to know about, not for fixes alone. (The name is
   *  from the pop-up this line replaced on 2 Jan 2027.) */
  popup?: boolean;
}

export interface Viewer {
  /** On any staff team. */
  isTeam: boolean;
  /** HOD or admin. */
  isHod: boolean;
}

export const PUBLIC_VIEWER: Viewer = { isTeam: false, isHod: false };

export function canSee(update: Pick<SiteUpdate, 'audience'>, viewer: Viewer): boolean {
  if (update.audience === 'everyone') return true;
  if (update.audience === 'team') return viewer.isTeam || viewer.isHod;
  return viewer.isHod;
}

export function visibleUpdates(all: readonly SiteUpdate[], viewer: Viewer): SiteUpdate[] {
  return all.filter((u) => canSee(u, viewer));
}

export const AREA_LABEL: Record<UpdateArea, string> = {
  papers: 'Past papers',
  checker: 'Checker',
  hod: 'HOD desk',
  games: 'Games',
  teachers: 'Teachers',
  site: 'Whole site',
};

/** "27 Nov 2026" from "2026-11-27", without the time-zone shift `new Date(iso)` would add. */
export function formatUpdateDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

/* ---------- One line of news on the staff screens ---------- */

/** A staff screen, and so the team reading it. */
export type StaffTeam = 'checker' | 'hod' | 'admin' | 'games';

/** What is news for each team: what changed on its own screens. Everything else waits on the Updates page. */
const TEAM_AREAS: Record<StaffTeam, readonly UpdateArea[]> = {
  checker: ['checker'],
  hod: ['hod'],
  admin: ['hod', 'teachers'],
  games: ['games'],
};

/** News never digs further back than this, so someone who signs in for the first time does not read old news. */
export const NEWS_MAX_AGE_DAYS = 21;

function daysBetween(fromIso: string, to: Date): number {
  const [y, m, d] = fromIso.split('-').map(Number);
  const from = Date.UTC(y, m - 1, d);
  const today = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((today - from) / 86_400_000);
}

/** The updates this team has not seen: marked `popup`, about its own screens, visible to this person, recent; newest
 *  first. The line names the first one. Empty means no line. */
export function teamNews(
  all: readonly SiteUpdate[],
  team: StaffTeam,
  viewer: Viewer,
  seen: ReadonlySet<string>,
  now: Date,
): SiteUpdate[] {
  return all.filter((u) => {
    if (!u.popup || u.features.length === 0 || seen.has(u.id)) return false;
    if (!TEAM_AREAS[team].includes(u.area) || !canSee(u, viewer)) return false;
    const age = daysBetween(u.date, now);
    return age >= 0 && age <= NEWS_MAX_AGE_DAYS;
  });
}

/** The words after "New:", from the update's first feature: "Skip a paper" reads "skip a paper", "HOD notes" stays. */
export function newsText(u: Pick<SiteUpdate, 'features'>): string {
  const t = u.features[0].title;
  return /^[A-Z][a-z]|^A /.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
}

const SEEN_KEY = 'shikshaq.updates.seen';

export function readSeenUpdates(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markUpdatesSeen(ids: readonly string[]): void {
  try {
    const seen = readSeenUpdates();
    ids.forEach((id) => seen.add(id));
    /* Keep the list short: only the newest 200 ids matter. */
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch {
    /* Storage blocked: the line goes for this visit and may show again next time. */
  }
}
