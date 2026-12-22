import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/* Browse, past papers view: scrolling must never show a paper the visitor filtered out, and must reach
   every paper that matches. Until 22 Dec 2026 later pages were a second request that had to repeat every
   filter; it once skipped two of them, and it only ever asked the empty `papers` table, so the list
   stopped at 24. Now the filters run once and "more" is a longer slice of that one list. */

const src = readFileSync(resolve(__dirname, './Browse.tsx'), 'utf8');

function slice(from: string, to: string): string {
  const a = src.indexOf(from);
  expect(a, from).toBeGreaterThan(-1);
  const b = src.indexOf(to, a);
  expect(b, to).toBeGreaterThan(a);
  return src.slice(a, b);
}

const firstPage = slice('async function fetchPapers', 'fetchPapers();');
const laterPages = slice('const loadMorePapers = useCallback', 'const papersInfiniteScrollRef');

describe('papers filters on page 1 and on later pages', () => {
  for (const [what, needle] of [
    ['subjects', "query.in('subject', filters.subjects)"],
    ['classes', "query.in('class', filters.classes)"],
    ['boards', "query.in('board', filters.boards)"],
    ['schools', "query.in('school', rawSchoolFilters)"],
    ['exam types', "query.in('exam_type', filters.examTypes)"],
  ] as const) {
    it(`${what}: filtered before anything is shown`, () => {
      expect(firstPage).toContain(needle);
    });
  }

  it('expands a school label to every raw school value', () => {
    expect(firstPage).toContain('filters.schools.flatMap((label) => rawSchoolsFor(label))');
  });

  it('keeps the whole filtered list, not just the first page of it', () => {
    expect(firstPage).toContain('setMatchedPapers([...bankMatches,');
    expect(src).toContain('matchedPapers.slice(0, papersShown)');
    expect(src).toContain('const papersTotal = matchedPapers.length;');
  });

  it('loading more asks the server for nothing, so it cannot forget a filter', () => {
    expect(laterPages).toContain('setPapersShown((n) => n + PAPERS_PAGE_SIZE)');
    expect(laterPages).not.toContain('supabase');
  });
});
