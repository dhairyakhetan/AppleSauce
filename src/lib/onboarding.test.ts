import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { hasSeenOnboarding, isReturningVisitor, markOnboardingSeen, noteVisit } from './onboarding';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('the first visit and the tour', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', store()); vi.stubGlobal('sessionStorage', store()); });
  afterEach(() => vi.unstubAllGlobals());

  it('a first visit stays a first visit for the whole tab, also after a reload, and is not "returning"', () => {
    expect(isReturningVisitor()).toBe(false);
    expect(noteVisit()).toBe(true);
    expect(noteVisit()).toBe(true);
    expect(isReturningVisitor()).toBe(false);
    markOnboardingSeen();
    expect(isReturningVisitor()).toBe(false);
    expect(hasSeenOnboarding()).toBe(true);
  });

  it('the next visit is a returning one, whether or not the tour was ever opened', () => {
    noteVisit();
    vi.stubGlobal('sessionStorage', store());
    expect(noteVisit()).toBe(false);
    expect(isReturningVisitor()).toBe(true);
  });

  it('someone who met the old tour is a returning visitor', () => {
    markOnboardingSeen();
    expect(noteVisit()).toBe(false);
    expect(isReturningVisitor()).toBe(true);
  });

  it('blocked storage never nags', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    expect(noteVisit()).toBe(false);
    expect(isReturningVisitor()).toBe(false);
    expect(hasSeenOnboarding()).toBe(true);
  });

  it('the tour never opens by itself, and the papers notice waits for a returning visitor', () => {
    const tour = readFileSync('src/components/ProductTour.tsx', 'utf8');
    expect(tour).not.toContain('claimFirstVisitPopup');
    expect(tour).toContain('New here? See how it works');
    expect(readFileSync('src/components/papers/papers-live-announcement.tsx', 'utf8')).toContain('isReturningVisitor()');
  });
});
