import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PAGE_CONTENT,
  createFooterContentLoader,
  footerHasNoText,
  footerTargets,
  type PageContent,
  type PageContentAsk,
} from './footer-content';

const row = (over: Partial<PageContent>): PageContent => ({
  id: 'x',
  page_type: 'general',
  subject_slug: null,
  board_slug: null,
  heading: 'h',
  short_content: null,
  full_content: 'c',
  ...over,
});

describe('footerTargets', () => {
  it('reads the subject from a subject page and the board from a board page', () => {
    expect(footerTargets('/maths-tuition-teachers-in-kolkata', '')).toEqual({ subjectSlug: 'maths', boardSlug: null });
    expect(footerTargets('/icse-tuition-teachers-in-kolkata', '')).toEqual({ subjectSlug: null, boardSlug: 'icse' });
    expect(footerTargets('/international-board-tuition-teachers-in-kolkata', '')).toEqual({ subjectSlug: null, boardSlug: 'ib' });
  });
  it('treats the all-teachers page and the home page as general', () => {
    expect(footerTargets('/all-tuition-teachers-in-kolkata', '')).toEqual({ subjectSlug: null, boardSlug: null });
    expect(footerTargets('/', '')).toEqual({ subjectSlug: null, boardSlug: null });
  });
  it('lets a board in the address win over the path', () => {
    expect(footerTargets('/maths-tuition-teachers-in-kolkata', 'ICSE,CBSE')).toEqual({ subjectSlug: 'maths', boardSlug: 'icse' });
  });
  it('knows teacher profiles bring their own text', () => {
    expect(footerHasNoText('/tuition-teachers/some-teacher')).toBe(true);
    expect(footerHasNoText('/')).toBe(false);
  });
});

describe('createFooterContentLoader', () => {
  it('asks once when the address changes while the first request is on its way', async () => {
    let release: (rows: PageContent[]) => void = () => {};
    const read = vi.fn(
      () => new Promise<PageContent[]>((resolve) => { release = resolve; }),
    );
    const loader = createFooterContentLoader(read);
    const a = loader.load('/maths-tuition-teachers-in-kolkata', '');
    const b = loader.load('/maths-tuition-teachers-in-kolkata', '');
    release([row({ id: 'maths', page_type: 'subject' })]);
    expect((await a).id).toBe('maths');
    expect((await b).id).toBe('maths');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('asks once for a page with no text of its own, and keeps the general text for the next page', async () => {
    const read = vi.fn(async (q: PageContentAsk) =>
      q.pageType === 'general' ? [row({ id: 'general' })] : [],
    );
    const loader = createFooterContentLoader(read);
    expect((await loader.load('/', '')).id).toBe('general');
    expect(read).toHaveBeenCalledTimes(1);
    // A subject page with no text of its own: one question for it, none for the general text again.
    expect((await loader.load('/biology-tuition-teachers-in-kolkata', '')).id).toBe('general');
    expect(read).toHaveBeenCalledTimes(2);
    expect((await loader.load('/history-tuition-teachers-in-kolkata', '')).id).toBe('general');
    expect(read).toHaveBeenCalledTimes(3);
    // Back to the first page: nothing is asked.
    await loader.load('/biology-tuition-teachers-in-kolkata', '');
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('falls back from subject and board to the subject, then to the general text', async () => {
    const asked: string[] = [];
    const read = async (q: PageContentAsk) => {
      asked.push(q.pageType);
      return q.pageType === 'general' ? [row({ id: 'general' })] : [];
    };
    const loader = createFooterContentLoader(read);
    expect((await loader.load('/maths-tuition-teachers-in-kolkata', 'icse')).id).toBe('general');
    expect(asked).toEqual(['subject_board', 'subject', 'general']);
  });

  it('never keeps a failure: the next visit asks again', async () => {
    const read = vi
      .fn<(q: PageContentAsk) => Promise<PageContent[]>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([row({ id: 'back' })]);
    const loader = createFooterContentLoader(read);
    expect(await loader.load('/', '')).toEqual(DEFAULT_PAGE_CONTENT);
    expect(loader.peek('/', '')).toBeUndefined();
    expect((await loader.load('/', '')).id).toBe('back');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reports a failed fallback and carries on with the default text', async () => {
    const onError = vi.fn();
    const read = async (q: PageContentAsk) => {
      if (q.pageType === 'general') throw new Error('offline');
      return [];
    };
    const loader = createFooterContentLoader(read, onError);
    expect(await loader.load('/physics-tuition-teachers-in-kolkata', '')).toEqual(DEFAULT_PAGE_CONTENT);
    expect(onError).toHaveBeenCalledWith('footer.general', expect.any(Error));
  });
});
