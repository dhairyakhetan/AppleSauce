import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/* Source-text checks for the Browse fetch rules that are wiring rather than logic: the pure parts
   live in lib/browse-filters.ts, lib/teacher-prefilter.ts and lib/browse-papers.ts and have their own tests. */

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
const browse = read('./Browse.tsx');

describe('Browse teacher fetch', () => {
  it('does not ask for the teacher bio, which nothing here shows', () => {
    expect(browse).not.toMatch(/selectCols = '[^']*\bbio\b/);
    expect(read('../components/TeacherCard.tsx')).not.toMatch(/\bbio\b/);
  });

  it('works out the request once, and a repeat of the one on its way starts nothing', () => {
    expect(browse).toContain('resolveTeacherRequest(searchParams, subjects)');
    expect(browse).toContain('if (inFlightKeyRef.current === requestKey) return;');
    expect(browse).toContain('lastFetchKeyRef.current = requestKey;');
    // The retry counter is part of the key, so pulling down to refresh really refetches.
    expect(browse).toContain('const requestKey = `${req.key}|${retryToken}`;');
  });

  it('asks for its first list at once, and only waits for quick taps after that', () => {
    expect(browse).toContain('const debounceMs = firstListRef.current ? 0 : req.searchQuery ? 300 : 250;');
    expect(browse).toMatch(/setTimeout\(\(\) => \{\s+firstListRef\.current = false;\s+fetchTeachers\(\);/);
  });

  it('a filter added and taken away again leaves nothing "still loading" behind', () => {
    // 24 Dec 2026: the shortcut for "this list is already here" left the abandoned request marked as running, so the page
    // stayed dimmed and picking the same filter again fetched nothing.
    const start = browse.indexOf('if (lastFetchKeyRef.current === requestKey && lastEnrichedRef.current) {');
    const shortcut = browse.slice(start, browse.indexOf('return;', start));
    for (const line of ['inFlightKeyRef.current = null;', 'setLoading(false);', 'setFetchError(false);']) expect(shortcut).toContain(line);
  });

  it('the address-to-filters effect and the fetch use the same merge rule', () => {
    expect(browse).toContain('mergeTextAndPicked(extractTextFilters(searchQuery, subjects), urlFilters)');
    expect(browse).toContain('effective: effectiveFilters');
    expect(browse).not.toContain('REPLACE all filters');
  });

  it('a name search reads the kept full list, and every kept list is short-lived', () => {
    // The list itself, kept five minutes and shared: lib/browse-list.test.ts.
    expect(browse).toContain('const list = await loadBrowseList();');
    expect(browse).toContain('forgetBrowseList();');
    expect(browse).not.toContain('CACHE_TTL.TEACHERS_LIST');
    expect(browse).toContain('prefilterCache.get(key)');
    expect(browse).toContain('await loadFiltered(req.key, effectiveFilters);');
    // A filtered list takes its cards from the kept list, each teacher once, and asks only for the ones it lacks.
    expect(browse).toContain('const missing = slugs.filter((slug) => !kept.has(slug));');
    expect(browse).toMatch(/const slugs = \[\s+\.\.\.new Set\(/);
  });

  it('says so when some teachers did not load, and when the upvote counts did not', () => {
    expect(browse).toContain('somePartial = chunked.partialFailure;');
    expect(browse).toContain('Some teachers could not be loaded');
    expect(browse).toContain('Upvote counts did not load');
  });

  it('a failed subject list shows the error with a Retry instead of an endless skeleton', () => {
    expect(browse).toContain('if (subjectsFailed) {');
    expect(browse).toContain('if (subjectsFailed) setSubjectsRetry');
  });

  it('reads the review count from the shared public-view read, and the papers table through the shared list', () => {
    expect(browse).toContain('loadApprovedReviewCount()');
    expect(browse).not.toContain("from('teacher_comments')");
    expect(browse).not.toContain("from('papers')");
    expect(read('../lib/approved-review-count.ts')).toContain("from('teacher_comments_public')");
  });
});

describe('Back and history', () => {
  it('only the filters changing writes the address, so Back is not undone', () => {
    expect(browse).toContain('if (prevFiltersRef.current === filters) return;');
  });

  it("a person's change adds one Back step; automatic ones replace the step", () => {
    expect(browse).toContain('setSearchParams(newParams, { replace: !addStep });');
    expect(browse).toContain('const addStep = byPerson && now - lastPushAtRef.current > 2000;');
    // The address catching up with the page is not a person's change.
    expect(browse).toContain('setFiltersState(mergedFilters);');
  });
});

describe('other files in this batch', () => {
  it('the sentence builder loads schools only for the papers sentence', () => {
    expect(read('../hooks/useSentenceBuilder.ts')).toContain("enabled: builderMode === 'papers'");
  });

  it('the search scrim has no blur at rest', () => {
    const sc = read('../components/SearchControl.tsx');
    expect(sc).toContain("reveal || scrimBlur ? 'backdrop-blur-md' : ''");
    expect(sc).not.toContain('fixed inset-0 backdrop-blur-md');
  });

  it('search reads the shared lists, and a failed papers list costs the papers only, until the next try', () => {
    const idx = read('../hooks/useSearchIndex.ts');
    expect(idx).toContain('loadSubmittedPapers()');
    expect(idx).toContain('loadPausedSlugs()');
    expect(idx).not.toContain("from('papers')");
    expect(idx).not.toContain(".eq('is_paused'");
    expect(idx).toContain('if (!pauseKnown)');
    expect(idx).toContain('loadSubmittedPapers().catch(() => null)');
    expect(idx).toContain('if (!submittedKnown)');
  });

  it('the papers nudge reads the shared submitted list', () => {
    const n = read('../components/browse/InlinePapersNudge.tsx');
    expect(n).toContain('loadSubmittedPapersOrNone()');
    expect(n).not.toContain("from('papers')");
  });
});
