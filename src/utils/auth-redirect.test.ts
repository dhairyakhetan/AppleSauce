import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAuthRedirect, saveAuthRedirect } from './authRedirect';
import { invalidateTeacherCache, setCache, getCache } from './cache';

/* A tiny localStorage: stored keys are own properties, as in a browser, so Object.keys lists them. */
class FakeStorage {
  getItem(k: string) {
    return Object.prototype.hasOwnProperty.call(this, k) ? ((this as any)[k] as string) : null;
  }
  setItem(k: string, v: string) {
    (this as any)[k] = String(v);
  }
  removeItem(k: string) {
    delete (this as any)[k];
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new FakeStorage());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the page to return to after sign-in', () => {
  it('is kept for 30 minutes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    saveAuthRedirect('/tuition-teachers/aroon/whatsapp-click');
    vi.setSystemTime(new Date('2026-12-23T10:29:00Z'));
    expect(getAuthRedirect()).toBe('/tuition-teachers/aroon/whatsapp-click');
    vi.setSystemTime(new Date('2026-12-23T10:31:00Z'));
    expect(getAuthRedirect()).toBeNull();
  });
});

describe('invalidateTeacherCache', () => {
  it('clears both the teacher row and the details row a profile keeps', () => {
    setCache('teacher_profile_row_aroon', { id: 1 }, 60_000);
    setCache('shikshaqmine_profile_v2_aroon', { Slug: 'aroon' }, 60_000);
    setCache('teacher_profile_row_other', { id: 2 }, 60_000);
    invalidateTeacherCache('aroon');
    expect(getCache('teacher_profile_row_aroon')).toBeNull();
    expect(getCache('shikshaqmine_profile_v2_aroon')).toBeNull();
    expect(getCache('teacher_profile_row_other')).toEqual({ id: 2 });
  });
});
