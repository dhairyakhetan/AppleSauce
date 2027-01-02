import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() }, auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() } },
}));

import { DEFAULT_TAB, TAB_ALIASES, TAB_GROUPS, TAB_KEYS, groupOfTab, resolveTabKey, tabBadge, tabBadgeLabel } from '@/lib/hod-tabs';
import { normaliseDeskCounts } from '@/lib/hod-publish';
import { TABS } from '@/pages/Hod';

describe('HOD desk tabs', () => {
  it('are in the order Vishal chose, and the page lists exactly these tabs', () => {
    expect(TAB_KEYS).toEqual(['assignments', 'send-to-ai', 'uploads', 'needs-you', 'ready', 'live', 'verifiers', 'ai-trust', 'requests', 'history', 'teacher-reviewers']);
    expect(TABS.map((t) => t.key)).toEqual([...TAB_KEYS]);
    expect(TABS.map((t) => t.label)).toEqual([
      'Assignments',
      'Send to AI',
      'Uploads',
      'Needs you',
      'Ready to go live',
      'Live papers',
      'Checkers',
      'AI trust',
      'Requests',
      'History',
      'Reviewers',
    ]);
  });

  it('sorts every tab into two rows, in order, and no tab is missing or twice', () => {
    expect(TAB_GROUPS.map((g) => g.label)).toEqual(['Papers', 'People']);
    expect(TAB_GROUPS.map((g) => [...g.keys])).toEqual([
      ['assignments', 'send-to-ai', 'uploads', 'needs-you', 'ready', 'live'],
      ['verifiers', 'ai-trust', 'requests', 'history', 'teacher-reviewers'],
    ]);
    // Read row by row, the tabs come out in exactly the tab order: the rows and the arrow keys agree.
    expect(TAB_GROUPS.flatMap((g) => [...g.keys])).toEqual([...TAB_KEYS]);
    expect(groupOfTab('ai-trust')?.label).toBe('People');
    expect(groupOfTab('live')?.label).toBe('Papers');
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

  it('draws each row with its name in front, the names out of the Tab order, and nothing that slides sideways', () => {
    const src = readFileSync('src/pages/Hod.tsx', 'utf8');
    expect(src).toContain('TAB_GROUPS.map((g) =>');
    expect(src).toContain('aria-label={g.label}');
    expect(src).toMatch(/<span aria-hidden className="[^"]*"\s*>\s*\{g\.label\}/);
    expect(src).toContain('flex flex-wrap items-center');
    expect(src).not.toContain('overflow-x-auto');
    expect(src).not.toContain('scrollBy');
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
