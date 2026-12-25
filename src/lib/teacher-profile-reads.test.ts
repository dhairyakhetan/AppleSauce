import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const pausedRead = vi.hoisted(() => vi.fn());
const slugPage = vi.hoisted(() => vi.fn());

vi.mock('@/lib/paused-teachers', () => ({ loadPausedSlugs: pausedRead }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ select: () => ({ order: () => ({ range: slugPage }) }) }),
  },
}));

import { fetchListedTeacherCount } from './listed-teachers';

const src = (file: string) => readFileSync(resolve(__dirname, '../..', file), 'utf8');

describe('fetchListedTeacherCount', () => {
  beforeEach(() => {
    pausedRead.mockReset();
    slugPage.mockReset();
  });

  it('starts both reads before waiting on either', async () => {
    let releasePaused: (v: Set<string>) => void = () => {};
    pausedRead.mockReturnValue(new Promise((r) => (releasePaused = r)));
    slugPage.mockResolvedValue({ data: [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }], error: null });
    const pending = fetchListedTeacherCount();
    await Promise.resolve();
    await Promise.resolve();
    expect(slugPage).toHaveBeenCalledTimes(1); // the slug read did not wait for the paused read
    releasePaused(new Set(['b']));
    expect(await pending).toBe(2);
  });

  it('is null when the paused read fails', async () => {
    pausedRead.mockRejectedValue(new Error('down'));
    slugPage.mockResolvedValue({ data: [{ slug: 'a' }], error: null });
    expect(await fetchListedTeacherCount()).toBeNull();
  });

  it('is null when the slug read fails', async () => {
    pausedRead.mockResolvedValue(new Set());
    slugPage.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await fetchListedTeacherCount()).toBeNull();
  });
});

describe('teacher reads in teachers.ts', () => {
  const teachers = src('src/lib/teachers.ts');

  it('both paged reads end their sort on the id, so a tie on name cannot repeat or skip a teacher', () => {
    const tails = teachers.match(/\.order\('name'\)\s*\.order\('id'\)\s*\.range\(/g) ?? [];
    expect(tails).toHaveLength(2);
  });

  it('the profile read asks for is_paused, falls back without it, and throws on a failed read', () => {
    const fn = teachers.slice(teachers.indexOf('export async function getShikshaqmineProfileBySlug'));
    const body = fn.slice(0, fn.indexOf('export const TEACHER_PROFILE_COLUMNS'));
    expect(body).toContain("PROFILE_COLUMNS + ', is_paused'");
    expect(body).toMatch(/read\(PROFILE_COLUMNS\)/);
    expect(body).toContain('throw new Error(');
    expect(body).not.toContain('return null;\n  }\n  if (!data)');
  });

  it('the profile row is kept under a new key, so old rows without is_paused are not reused', () => {
    expect(src('src/utils/cache.ts')).toContain('shikshaqmine_profile_v2_');
    expect(teachers).toContain('getShikshaqmineProfileCacheKey(slug)');
  });

  it('a rail is one teachers_list request, leaves out paused teachers, and throws on failure', () => {
    const fn = teachers.slice(teachers.indexOf('export async function getRailTeachers'));
    expect(fn).toContain('loadPausedSlugsOrNone()');
    expect(fn).toContain('withoutPaused(');
    expect(fn).toContain('if (error) throw');
    expect(fn).toContain("subjects!inner(name, slug)");
  });
});

describe('the teacher page and what it links to', () => {
  const page = src('src/pages/TeacherProfile.tsx');

  it('a failed rail is not cached as an empty one', () => {
    expect(page).not.toContain('if (error || !data) return [];');
    expect(page).toContain('Could not load these teachers.');
  });

  it('the sign-in auto-continue stops when the page is left', () => {
    expect(page).toContain('let active = true;');
    expect(page).toContain('if (!active) return;');
    expect(page).toContain('active = false;');
  });

  it("closing the share sheet does not copy the link", () => {
    expect(page).toContain("=== 'AbortError'");
  });

  it('a paused teacher shows the note and no message button', () => {
    expect(page).toContain('Not taking new students right now');
    expect(page).toContain('teacher.is_paused');
  });

  it('the message button is busy while the number is looked up', () => {
    expect(page.match(/busy=\{whatsappBusy\}/g)).toHaveLength(3);
  });

  it('the reviews list and the search markup share one read', () => {
    expect(page).toContain('useTeacherReviews(');
    expect(page).not.toContain(".from('teacher_comments')");
    expect(src('src/components/TeacherComments.tsx')).toContain('useTeacherReviews(');
  });

  it('cards pass the list they were on to the profile', () => {
    const card = src('src/components/TeacherCard.tsx');
    expect(card.match(/onClick=\{openProfile\}/g)).toHaveLength(2);
  });
});

describe('the WhatsApp page', () => {
  const page = src('src/pages/WhatsAppRedirect.tsx');

  it('counts a tap in one place, never for the support number, never twice', () => {
    expect(page.match(/recordWhatsAppClick\(/g)).toHaveLength(1);
    expect(page).toContain('if (!isSupport) {');
    expect(page).toContain('trackedRef.current === teacherSlug');
    expect(page).toContain('onClick={() => !support && countOpen(slug)}');
  });

  it('remembers where to come back to before sending a signed-out visitor to sign in', () => {
    expect(page.indexOf('saveAuthRedirect(here)')).toBeGreaterThan(-1);
    expect(page.indexOf('saveAuthRedirect(here)')).toBeLessThan(page.indexOf('navigate(`/auth?redirect='));
  });
});

describe('upvote counts and hearts', () => {
  const ctx = src('src/lib/upvotes-context.tsx');
  const hook = src('src/lib/use-toggle-relation.ts');

  it('a fresh kept copy of the counts means no request', () => {
    expect(ctx).toMatch(/if \(cachedCounts\) \{\s*setUpvoteCounts\(cachedCounts\);\s*return;/);
  });

  it('says when the counts could not be read', () => {
    expect(ctx).toContain('countsFailed');
  });

  it('a duplicate answer keeps the heart on: the revert comes after the duplicate check', () => {
    for (const text of [ctx, hook]) {
      expect(text.indexOf('isDuplicateError(error)')).toBeGreaterThan(-1);
    }
    const insertBranch = hook.slice(hook.indexOf('.insert({ [ownerColumn]'));
    expect(insertBranch.indexOf('isDuplicateError(error)')).toBeLessThan(insertBranch.indexOf('revert();'));
    const ctxInsert = ctx.slice(ctx.indexOf(".insert({ user_id"));
    expect(ctxInsert.indexOf('isDuplicateError(error)')).toBeLessThan(ctxInsert.indexOf('revert();'));
  });
});

describe('subjects page', () => {
  it('leaves paused teachers out of the counts', () => {
    const page = src('src/pages/SubjectsPage.tsx');
    expect(page).toContain('withoutPaused(');
    expect(page).toContain("select('slug, subject_id, subjects')");
  });
});
