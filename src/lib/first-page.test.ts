import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const preloadPage = vi.fn();
const loadBrowseList = vi.fn();
const loadPaper = vi.fn();
const loadPaperQuestions = vi.fn();
const loadPaperIndex = vi.fn();
const prefetchQuery = vi.fn();
vi.mock('@/lib/lazy-page', () => ({ preloadPage: (n: string) => preloadPage(n) }));
vi.mock('@/lib/browse-list', () => ({ loadBrowseList: () => loadBrowseList() }));
vi.mock('@/lib/question-bank', () => ({
  loadPaper: (id: string) => loadPaper(id),
  loadPaperIndex: () => loadPaperIndex(),
  loadPaperQuestions: (id: string, signedIn: boolean) => loadPaperQuestions(id, signedIn),
}));
vi.mock('@/lib/query-client', () => ({ queryClient: { prefetchQuery: (q: unknown) => prefetchQuery(q) } }));
vi.mock('@/lib/teacher-profile-query', () => ({ teacherProfileQuery: (slug: string) => ({ slug }) }));
const { CODE_WAIT_MS, DATA_WAIT_MS, firstPageReady } = await import('@/lib/first-page');

const replaceState = vi.fn();
let keys: Record<string, string> = {};
function at(pathname: string, search = '', hash = '') {
  vi.stubGlobal('window', { location: { pathname, search, hash }, history: { state: null, replaceState } });
  vi.stubGlobal('localStorage', keys);
}
const never = new Promise<never>(() => {});

beforeEach(() => {
  keys = {};
  for (const f of [preloadPage, loadBrowseList, loadPaper, loadPaperQuestions, loadPaperIndex, prefetchQuery, replaceState]) f.mockReset();
  preloadPage.mockResolvedValue({});
  loadBrowseList.mockResolvedValue({});
  loadPaperIndex.mockResolvedValue([]);
  loadPaper.mockResolvedValue({ id: '0c9771', needsReview: false });
  loadPaperQuestions.mockResolvedValue([]);
  prefetchQuery.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('firstPageReady', () => {
  it('fetches the code of the page at the address, with or without a closing slash', async () => {
    at('/past-papers/');
    await firstPageReady('/past-papers/');
    expect(preloadPage).toHaveBeenCalledWith('PastPapers');
    at('/');
    await firstPageReady('/');
    expect(preloadPage).toHaveBeenLastCalledWith('Index');
  });

  it('asks for the teacher, or the paper and its free questions, without waiting for the code', async () => {
    preloadPage.mockReturnValue(never);
    at('/tuition-teachers/ashok-singh');
    void firstPageReady('/tuition-teachers/ashok-singh');
    expect(prefetchQuery).toHaveBeenCalledWith({ slug: 'ashok-singh' });
    at('/past-papers/0c9771');
    void firstPageReady('/past-papers/0c9771');
    await vi.waitFor(() => expect(loadPaperQuestions).toHaveBeenCalledWith('0c9771', false));
  });

  it('leaves the questions to the page for somebody who may be signed in', async () => {
    keys = { 'sb-abc-auth-token': '{}' };
    at('/past-papers/0c9771');
    await firstPageReady('/past-papers/0c9771');
    keys = {};
    at('/past-papers/0c9771', '?code=123');
    await firstPageReady('/past-papers/0c9771');
    expect(loadPaper).toHaveBeenCalledTimes(2);
    expect(loadPaperQuestions).not.toHaveBeenCalled();
  });

  it('never asks for the questions of a paper that is not open yet', async () => {
    loadPaper.mockResolvedValue({ id: '0c9771', needsReview: true });
    at('/past-papers/0c9771');
    await firstPageReady('/past-papers/0c9771');
    expect(loadPaperQuestions).not.toHaveBeenCalled();
  });

  it('puts the filter of a subject page in the address before the first draw', async () => {
    preloadPage.mockResolvedValue({ firstAddress: (p: string, s: string) => `${p}${s || '?'}filter_subjects=Maths` });
    at('/maths-tuition-teachers-in-kolkata', '', '#list');
    await firstPageReady('/maths-tuition-teachers-in-kolkata');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/maths-tuition-teachers-in-kolkata?filter_subjects=Maths#list');
  });

  it("sends the page's own first questions, with the address it will really have", async () => {
    const firstReads = vi.fn();
    replaceState.mockImplementation((_s: unknown, _t: string, url: string) => at('/icse-tuition-teachers-in-kolkata', url.slice(url.indexOf('?'))));
    preloadPage.mockResolvedValue({ firstAddress: (p: string) => `${p}?filter_boards=ICSE`, firstReads });
    at('/icse-tuition-teachers-in-kolkata');
    await firstPageReady('/icse-tuition-teachers-in-kolkata');
    expect(firstReads).toHaveBeenCalledWith('?filter_boards=ICSE');
  });

  it('lets those questions leave before the drawing starts and keeps the phone busy', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    preloadPage.mockResolvedValue({ firstReads: vi.fn() });
    at('/');
    void firstPageReady('/').then(done);
    await vi.advanceTimersByTimeAsync(20);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40);
    expect(done).toHaveBeenCalled();
  });

  it('gives up waiting: a slow file or a slow answer never keeps the app away', async () => {
    vi.useFakeTimers();
    preloadPage.mockReturnValue(never);
    prefetchQuery.mockReturnValue(never);
    at('/tuition-teachers/a');
    const done = vi.fn();
    void firstPageReady('/tuition-teachers/a').then(done);
    await vi.advanceTimersByTimeAsync(CODE_WAIT_MS + DATA_WAIT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });

  it('an address that cannot be read still gets its page', async () => {
    at('/past-papers/%');
    await expect(firstPageReady('/past-papers/%')).resolves.toBeUndefined();
    expect(preloadPage).toHaveBeenCalledWith('BankPaper');
    expect(loadPaper).not.toHaveBeenCalled();
  });

  it('a failure is not its business: the page shows it and offers the Retry', async () => {
    preloadPage.mockRejectedValue(new Error('offline'));
    loadPaper.mockRejectedValue(new Error('offline'));
    at('/past-papers/0c9771');
    await expect(firstPageReady('/past-papers/0c9771')).resolves.toBeUndefined();
  });
});
