import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPendingAction, readPendingAction, setPendingAction } from './pending-teacher-action';

describe('what a signed-out visitor tapped', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
  });

  it('is kept for that teacher only', () => {
    setPendingAction('save', 'rina-sen');
    expect(readPendingAction('rina-sen')).toBe('save');
    expect(readPendingAction('arjun-dutta')).toBeNull();
  });

  it('is dropped when the sheet is closed, and after ten minutes', () => {
    setPendingAction('message', 'rina-sen');
    expect(readPendingAction('rina-sen', Date.now() + 9 * 60 * 1000)).toBe('message');
    expect(readPendingAction('rina-sen', Date.now() + 11 * 60 * 1000)).toBeNull();
    clearPendingAction();
    expect(readPendingAction('rina-sen')).toBeNull();
  });
});
