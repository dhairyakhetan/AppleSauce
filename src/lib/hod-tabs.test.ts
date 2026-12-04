import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() }, auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() } },
}));

import { DEFAULT_TAB, TAB_ALIASES, TAB_GROUPS, TAB_KEYS, groupOfTab, resolveTabKey, tabBadge, tabBadgeLabel } from '@/lib/hod-tabs';
import { normaliseDeskCounts } from '@/lib/hod-publish';
import { TABS } from '@/pages/Hod';

describe('HOD desk tabs', () => {
  it('are in the owner order, and the page lists exactly these tabs', () => {
    expect(TAB_KEYS).toEqual(['needs-you', 'send-to-ai', 'ready', 'live', 'uploads', 'assignments', 'verifiers', 'ai-trust', 'teacher-reviewers', 'requests', 'history']);
    expect(TABS.map((t) => t.key)).toEqual([...TAB_KEYS]);
    expect(TABS.map((t) => t.label)).toEqual([
      'Needs you',
      'Send to AI',
      'Ready to go live',
      'Live papers',
      'Uploads',
      'Assignments',
      'Checkers',
      'AI trust',
      'Reviewers',
      'Requests',
      'History',
    ]);
  });

  it('keeps Needs you first and History last', () => {
    expect(TAB_KEYS[0]).toBe('needs-you');
    expect(TAB_KEYS[TAB_KEYS.length - 1]).toBe('history');
    expect(TABS[0].key).toBe('needs-you');
    expect(TABS[TABS.length - 1].key).toBe('history');
  });

  it('sorts every tab into one of three groups, in order, and no tab is missing or twice', () => {
    expect(TAB_GROUPS.map((g) => g.label)).toEqual(['Paper checking', 'Teachers', 'Everyone']);
    expect(TAB_GROUPS.map((g) => [...g.keys])).toEqual([
      ['needs-you', 'send-to-ai', 'ready', 'live', 'uploads', 'assignments', 'verifiers', 'ai-trust'],
      ['teacher-reviewers'],
      ['requests', 'history'],
    ]);
    // Read group by group, the tabs come out in exactly the tab order: the row and the arrow keys agree.
    expect(TAB_GROUPS.flatMap((g) => [...g.keys])).toEqual([...TAB_KEYS]);
    expect(groupOfTab('ai-trust')?.label).toBe('Paper checking');
    expect(groupOfTab('teacher-reviewers')?.label).toBe('Teachers');
    expect(groupOfTab('history')?.label).toBe('Everyone');
    expect(groupOfTab('nonsense')).toBeUndefined();
  });

  it('keeps every old ?tab= name working', () => {
    for (const [alias, key] of Object.entries(TAB_ALIASES)) {
      expect(TAB_KEYS).toContain(key);
      expect(resolveTabKey(alias)).toBe(key);
    }
    expect(resolveTabKey('live-papers')).toBe('live');
    expect(resolveTabKey('student-uploads')).toBe('uploads');
    expect(resolveTabKey('ready-to-go-live')).toBe('ready');
    expect(resolveTabKey('needs_you')).toBe('needs-you');
  });

  it('draws one labelled group per department inside the one scrolling row, with the labels out of the Tab order', () => {
    const src = readFileSync('src/pages/Hod.tsx', 'utf8');
    expect(src).toContain('TAB_GROUPS.map((g) =>');
    expect(src).toContain('role="group" aria-label={g.label}');
    expect(src).toMatch(/<span\s+aria-hidden\s+className="[^"]*rounded-full[^"]*"\s*>\s*\{g\.label\}/);
    // No raw colours or white backgrounds in the pill, so it works in dark mode too.
    const pill = src.slice(src.indexOf('{g.label}') - 400, src.indexOf('{g.label}'));
    expect(pill).not.toMatch(/#[0-9a-fA-F]{3,6}|bg-white/);
  });

  it('opens on Needs you by default and for anything unknown', () => {
    expect(DEFAULT_TAB).toBe('needs-you');
    expect(resolveTabKey(null)).toBe('needs-you');
    expect(resolveTabKey('nonsense')).toBe('needs-you');
  });

  it('keeps ?tab=escalated working as an alias for Needs you', () => {
    expect(resolveTabKey('escalated')).toBe('needs-you');
  });

  it('knows every real key', () => {
    for (const k of TAB_KEYS) expect(resolveTabKey(k)).toBe(k);
  });

  it('puts count badges on Needs you, Ready and Student uploads only, from hod_desk_counts', () => {
    const c = normaliseDeskCounts({ needs_you: 9, needs_you_questions: 204, ready: 2, ready_ok: 0, student_uploads_pending: 3, live: 1506, hidden: 5 });
    expect(tabBadge('needs-you', c)).toBe(204);
    expect(tabBadge('ready', c)).toBe(0);
    expect(tabBadge('uploads', c)).toBe(3);
    expect(tabBadge('live', c)).toBe(0);
    expect(tabBadge('history', c)).toBe(0);
    expect(tabBadge('ready', null)).toBe(0);
    expect(tabBadgeLabel('needs-you', c)).toBe('204 questions waiting for you');
    expect(tabBadgeLabel('ready', c)).toBe('0 papers can go live now, 2 blocked');
  });

  it('counts only the papers that can really go live on the Ready tab, not the blocked ones', () => {
    const c = normaliseDeskCounts({ ready: 85, ready_ok: 26 });
    expect(tabBadge('ready', c)).toBe(26);
    expect(tabBadgeLabel('ready', c)).toBe('26 papers can go live now, 59 blocked');
    expect(tabBadgeLabel('ready', normaliseDeskCounts({ ready: 1, ready_ok: 1 }))).toBe('1 paper can go live now');
  });

  it('puts the requests waiting for the HOD on the Requests tab, from their own count', () => {
    expect(tabBadge('requests', null, 4)).toBe(4);
    expect(tabBadge('requests', null)).toBe(0);
    expect(tabBadge('live', null, 4)).toBe(0);
    expect(tabBadgeLabel('requests', null, 1)).toBe('1 request waiting for you');
    expect(tabBadgeLabel('requests', null, 3)).toBe('3 requests waiting for you');
    expect(resolveTabKey('requests')).toBe('requests');
  });

  it('uses no em or en dashes in any tab label or hint', () => {
    for (const t of TABS) expect(`${t.label} ${t.hint}`).not.toMatch(/[–—]/);
  });
});
