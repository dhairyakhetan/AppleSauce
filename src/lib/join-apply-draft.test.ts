import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOIN_DRAFT_KEY, clearJoinDraft, firstNameOf, openJoinDraft, parseJoinDraft, saveJoinDraft, whenLeft } from './join-apply-draft';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const DAY = 86_400_000;
const NOW = new Date(2027, 0, 6, 18, 0).getTime(); // a Wednesday

describe('the half-filled teacher application', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', store()); vi.stubGlobal('sessionStorage', store()); });
  afterEach(() => vi.unstubAllGlobals());

  it('comes back at once in the same tab, and is only offered after the tab was closed', () => {
    saveJoinDraft(2, { name: 'Rina Sen', mou_consent: true }, NOW);
    expect(openJoinDraft(5, NOW).restored).toMatchObject({ step: 2, formData: { name: 'Rina Sen', mou_consent: false } });
    vi.stubGlobal('sessionStorage', store());
    const later = openJoinDraft(5, NOW + 3 * DAY);
    expect(later.restored).toBeNull();
    expect(later.offered?.step).toBe(2);
  });

  it('is gone after a week, and the old text is removed from the phone', () => {
    saveJoinDraft(1, { name: 'Rina' }, NOW);
    vi.stubGlobal('sessionStorage', store());
    expect(openJoinDraft(5, NOW + 7 * DAY - 1).offered).not.toBeNull();
    expect(openJoinDraft(5, NOW + 7 * DAY + 1)).toEqual({ restored: null, offered: null });
    expect(localStorage.getItem(JOIN_DRAFT_KEY)).toBeNull();
  });

  it('an untouched form is never kept, so it cannot replace an earlier one', () => {
    saveJoinDraft(3, { name: 'Rina' }, NOW);
    saveJoinDraft(0, { name: '', subjects: ' ', mou_consent: false }, NOW);
    expect(openJoinDraft(5, NOW).restored?.step).toBe(3);
  });

  it('a form open while the site was updated keeps its answers', () => {
    sessionStorage.setItem(JOIN_DRAFT_KEY, JSON.stringify({ step: 4, formData: { name: 'Arun' } }));
    expect(openJoinDraft(5, NOW).restored).toMatchObject({ step: 4, formData: { name: 'Arun' } });
  });

  it('sending or starting again clears everything; broken or odd text is ignored', () => {
    saveJoinDraft(1, { name: 'Rina' }, NOW);
    clearJoinDraft();
    expect(openJoinDraft(5, NOW)).toEqual({ restored: null, offered: null });
    for (const raw of ['', '{', '[]', '{"formData":[]}', '{"formData":{"name":"x"}}', null]) expect(parseJoinDraft(raw, NOW, 5)).toBeNull();
    expect(parseJoinDraft(JSON.stringify({ step: 99, formData: { name: 'x' }, savedAt: NOW }), NOW, 5)?.step).toBe(0);
  });

  it('says who and when in plain words', () => {
    expect(firstNameOf({ name: '  Rina  Sen ' })).toBe('Rina');
    expect(firstNameOf({})).toBe('');
    expect(whenLeft(NOW - 3600_000, NOW)).toBe('today');
    expect(whenLeft(NOW - DAY, NOW)).toBe('yesterday');
    expect(whenLeft(NOW - 3 * DAY, NOW)).toBe('on Sunday');
  });
});
