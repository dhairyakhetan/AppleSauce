import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRecommendDraft, readRecommendDraft, saveRecommendDraft } from './recommend-draft';

describe('recommend a teacher: what was typed is kept through sign-in', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const form = { teacherName: 'Rina Sen', subject: 'Maths', area: 'Salt Lake', contact: '', reason: 'Explains slowly.' };

  it('gives back exactly what was typed, and nothing once it is sent', () => {
    saveRecommendDraft(form);
    expect(readRecommendDraft()).toEqual(form);
    clearRecommendDraft();
    expect(readRecommendDraft().teacherName).toBe('');
  });

  it('reads a broken note as an empty form', () => {
    store.set('shikshaq_recommend_draft', '{oops');
    expect(readRecommendDraft().teacherName).toBe('');
    store.set('shikshaq_recommend_draft', '{"teacherName":5,"subject":"Maths"}');
    expect(readRecommendDraft()).toMatchObject({ teacherName: '', subject: 'Maths' });
  });
});
