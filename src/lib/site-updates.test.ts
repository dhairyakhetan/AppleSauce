import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

import { SITE_UPDATES } from '@/content/site-updates';
import {
  canSee, formatUpdateDate, newsText, teamNews, visibleUpdates, PUBLIC_VIEWER,
  type SiteUpdate,
} from '@/lib/site-updates';

/* The Updates page's content is written by hand (by Claude, with every pull request), so
   these checks catch the mistakes a hand-written list makes: a duplicate id, the order
   slipping, a dash the site's copy rule forbids, a button to a page that does not exist. */

const APP_ROUTES = fs.readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8');

const ROUTE_PATHS = [...APP_ROUTES.matchAll(/path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== '*');

/** True when App.tsx declares the page: an exact route, or a section route like "/games/*". */
function routeExists(to: string): boolean {
  const pathname = to.split(/[?#]/)[0];
  return ROUTE_PATHS.some((p) => (p.endsWith('/*') ? pathname.startsWith(p.slice(0, -1)) || pathname === p.slice(0, -2) : p === pathname));
}

function allText(u: SiteUpdate): string[] {
  return [
    u.title, u.summary, ...u.fixes,
    ...u.features.flatMap((f) => [f.title, f.body, f.where, ...f.steps, f.mockup.title, ...f.mockup.lines, f.mockup.action ?? '', f.cta?.label ?? '']),
  ];
}

describe('the updates list', () => {
  it('has entries', () => {
    expect(SITE_UPDATES.length).toBeGreaterThan(0);
  });

  it('every id is unique', () => {
    const ids = SITE_UPDATES.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is newest first', () => {
    for (let i = 1; i < SITE_UPDATES.length; i++) {
      expect(SITE_UPDATES[i - 1].date >= SITE_UPDATES[i].date, `${SITE_UPDATES[i - 1].id} before ${SITE_UPDATES[i].id}`).toBe(true);
    }
  });

  it('dates are real YYYY-MM-DD days', () => {
    for (const u of SITE_UPDATES) {
      expect(u.date, u.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(u.date)), u.id).toBe(false);
    }
  });

  it('has no em or en dashes (site copy rule)', () => {
    for (const u of SITE_UPDATES) {
      for (const t of allText(u)) expect(/[–—]/.test(t), `${u.id}: ${t}`).toBe(false);
    }
  });

  it('every entry says something: a feature or a fix', () => {
    for (const u of SITE_UPDATES) expect(u.features.length + u.fixes.length, u.id).toBeGreaterThan(0);
  });

  it('every feature has steps and mockup lines', () => {
    for (const u of SITE_UPDATES) {
      for (const f of u.features) {
        expect(f.steps.length, `${u.id} ${f.title}`).toBeGreaterThan(0);
        expect(f.mockup.lines.length, `${u.id} ${f.title}`).toBeGreaterThan(0);
      }
    }
  });

  it('every button goes to a page the site has', () => {
    for (const u of SITE_UPDATES) {
      for (const f of u.features) {
        if (f.cta) expect(routeExists(f.cta.to), `${u.id}: ${f.cta.to}`).toBe(true);
      }
    }
  });
});

const make = (over: Partial<SiteUpdate>): SiteUpdate => ({
  id: 'x', date: '2026-11-30', title: 't', summary: 's', area: 'hod', audience: 'hod',
  features: [{ title: 'f', body: 'b', steps: ['a'], where: 'w', mockup: { kind: 'list', title: 'm', lines: ['l'] } }],
  fixes: [], popup: true, ...over,
});

describe('who sees what', () => {
  it('the public sees only everyone entries', () => {
    expect(canSee({ audience: 'everyone' }, PUBLIC_VIEWER)).toBe(true);
    expect(canSee({ audience: 'team' }, PUBLIC_VIEWER)).toBe(false);
    expect(canSee({ audience: 'hod' }, PUBLIC_VIEWER)).toBe(false);
  });

  it('a checker sees team entries but not HOD ones', () => {
    const checker = { isTeam: true, isHod: false };
    expect(canSee({ audience: 'team' }, checker)).toBe(true);
    expect(canSee({ audience: 'hod' }, checker)).toBe(false);
  });

  it('an HOD sees everything', () => {
    const hod = { isTeam: true, isHod: true };
    expect(visibleUpdates([make({ audience: 'everyone' }), make({ id: 'y', audience: 'team' }), make({ id: 'z' })], hod)).toHaveLength(3);
  });
});

describe('the one line of news on a staff screen', () => {
  const hod = { isTeam: true, isHod: true };
  const checker = { isTeam: true, isHod: false };
  const now = new Date('2026-11-30T10:00:00Z');
  const ids = (us: { id: string }[]) => us.map((u) => u.id);

  it('each team reads only what changed on its own screens', () => {
    const all = [make({ id: 'g', area: 'games', audience: 'team' }), make({ id: 'c', area: 'checker', audience: 'team' }), make({ id: 'h', area: 'hod' }), make({ id: 's', area: 'site', audience: 'everyone' })];
    expect(ids(teamNews(all, 'checker', checker, new Set(), now))).toEqual(['c']);
    expect(ids(teamNews(all, 'checker', hod, new Set(), now))).toEqual(['c']);
    expect(ids(teamNews(all, 'hod', hod, new Set(), now))).toEqual(['h']);
    expect(ids(teamNews(all, 'admin', hod, new Set(), now))).toEqual(['h']);
    expect(ids(teamNews(all, 'games', checker, new Set(), now))).toEqual(['g']);
  });

  it('a checker never reads an HOD-only entry', () => {
    expect(teamNews([make({ area: 'checker', audience: 'hod' })], 'checker', checker, new Set(), now)).toEqual([]);
  });

  it('skips what was seen, what is not marked, what has no feature, and old news', () => {
    const one = (o: object, seen: string[] = []) => teamNews([make({ area: 'hod', ...o })], 'hod', hod, new Set(seen), now);
    expect(one({})).toHaveLength(1);
    expect(one({}, ['x'])).toEqual([]);
    expect(one({ popup: false })).toEqual([]);
    expect(one({ features: [] })).toEqual([]);
    expect(one({ date: '2026-10-01' })).toEqual([]);
    expect(one({ date: '2026-12-05' })).toEqual([]);
  });

  it('reads as one short sentence', () => {
    const t = (title: string) => newsText({ features: [{ ...make({}).features[0], title }] });
    expect(t('Skip a paper you are stuck on')).toBe('skip a paper you are stuck on');
    expect(t('A leaderboard for the team')).toBe('a leaderboard for the team');
    expect(t('HOD notes')).toBe('HOD notes');
    expect(t('AI trust')).toBe('AI trust');
  });

  it('no pop-up covers a staff page any more: the line sits on the four staff screens', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).not.toContain('WhatsNew');
    for (const [f, team] of [['src/pages/Checker.tsx', 'checker'], ['src/pages/Hod.tsx', 'hod'], ['src/pages/admin/index.tsx', 'admin'], ['src/pages/Games.tsx', 'games']])
      expect(readFileSync(f, 'utf8'), f).toContain(`<TeamNews team="${team}" />`);
  });
});

it('formats a date without shifting the day', () => {
  expect(formatUpdateDate('2026-11-30')).toBe('30 Nov 2026');
});
