import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/* Source-text checks on the home page's reads (the page itself needs a DOM). */
const src = readFileSync(resolve(__dirname, 'Index.tsx'), 'utf8');
const landing = src.slice(src.indexOf("queryKey: ['home', 'landing']"), src.indexOf("queryKey: ['home', 'papers']"));
const papers = src.slice(src.indexOf("queryKey: ['home', 'papers']"), src.indexOf('const featuredTeachers'));

describe('home page reads', () => {
  it('the teachers, subjects and counts do not wait for the paper index', () => {
    expect(landing.length).toBeGreaterThan(1000);
    expect(landing).not.toContain('loadPaperIndex(');
    expect(papers).toContain('await loadPaperIndex()');
  });

  it('the paper rail still chooses its papers the same way', () => {
    expect(papers).toContain('pickVariedRecent(bankAsCoverSource, 10)');
    expect(src).not.toMatch(/import \{[^}]*fetchLatestPublishedPapers/);
  });

  it('asks for the honorifics beside the teacher list, not after it', () => {
    expect(landing).toContain('loadHonorifics()');
    expect(landing).not.toContain('getShikshaqmineBasicBySlugs');
  });

  it('leaves paused teachers out of the featured rail and the quotes', () => {
    expect(landing).toContain('withoutPaused(allTeachersRes.data');
    expect(src).toContain('pausedSlugs.has(slug)');
  });

  it('counts reviews through the public view', () => {
    expect(src).toContain('loadApprovedReviewCount()');
    expect(src).not.toContain(".from('teacher_comments')");
  });

  it('gives every try-again panel a real Try again button', () => {
    expect(src.match(/label: 'Try again'/g)?.length).toBe(3);
    expect(src).toContain('homeRefetch()');
    expect(src).toContain('papersRefetch()');
  });

  it('gives the recent-questions avatar a width and height', () => {
    const i = src.indexOf('src={validateImageSrc(q.teacherImageUrl)}');
    expect(src.slice(i, i + 400)).toMatch(/width=\{30\}\s+height=\{30\}/);
  });
});
