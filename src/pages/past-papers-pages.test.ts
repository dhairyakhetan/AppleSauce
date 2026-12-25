import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/* Source-level guards for the past-papers pages (browse, reader, submit). The
   pages are big and fetch-driven, so what is pinned here is the wording and the
   wiring that reviews found wrong, not a render. */
const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
// Code and copy only: the comments around a fix legitimately name the old bug.
const noComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

describe('PaperResults', () => {
  const src = read('PaperResults.tsx');
  const code = noComments(src);

  it('meta description makes no promise the site does not keep', () => {
    expect(code).not.toMatch(/no download/i);
    expect(code).not.toMatch(/no sign-up wall/i);
    expect(code).toContain('the first two questions of every paper need no account');
  });

  it('does not lock cards behind "Sign in to read": papers are soft-gated', () => {
    expect(code).not.toContain('locked={!user}');
    expect(code).toContain('<PaperSheetCard paper={p} />');
  });

  it('the old papers table is read through the shared list, never on its own', () => {
    expect(code).not.toContain("from('papers')");
    expect(code).toContain('loadSubmittedPapersOrNone');
  });

  it('the list is the bank plus the submitted papers, every page, with one "Show more"', () => {
    expect(code).toContain('const allMatches = useMemo(() => [...bankMatches, ...papers]');
    expect(code).not.toContain('page === 0 ?');
  });

  it('how far the list was opened is kept per search, so Back restores it', () => {
    expect(code).toContain('readShown(searchKey, BANK_STEP)');
    expect(code).toContain('writeShown(searchKey, n)');
  });

  it('the empty state waits for the bank index only, not for the old table', () => {
    expect(code).toContain('const listLoading = bankQuery.isPending;');
    expect(code).toContain('const isDeadEnd = !listLoading &&');
    expect(code).toMatch(/\{listLoading && shownPapers\.length === 0 \? \(/);
  });
});

describe('PastPapers', () => {
  const code = noComments(read('PastPapers.tsx'));

  it('the shelf sorted by exam year is not called "Recently added"', () => {
    expect(code).not.toContain('>Recently added<');
    expect(code).toContain('>Latest papers<');
  });

  it('an error from the bank shows the error panel, and retry does not reload the page', () => {
    expect(code).toContain('const loadError = bankQuery.isError;');
    expect(code).not.toContain('window.location.reload()');
    expect(code).toContain('bankQuery.refetch()');
  });

  it('the old table cannot fail the page, and the switched-off lists are not requested', () => {
    expect(code).not.toContain("from('papers')");
    expect(code).not.toContain('paper_read_stats');
    expect(code).not.toContain("from('paper_reads')");
    expect(code).toContain('loadSubmittedPapersOrNone');
    expect(code).toContain('loadMyPaperReads');
  });

  it('the Latest papers shelf does not wait for the whole index', () => {
    expect(code).toContain('const shelfPending = ');
    expect(code).toContain('!shelfPending && !loadError && recentPapers.length > 0');
  });

  it('subject and board counts leave out Coming soon papers', () => {
    expect(code).toContain('if (p._needsReview) return;');
  });
});

describe('BankPaper', () => {
  const code = noComments(read('BankPaper.tsx'));

  it('searches options as well as the stem', () => {
    expect(code).toContain('questionMatchesSearch(row, needle)');
    expect(code).not.toContain('row.t.toLowerCase().includes(needle)');
  });

  it('counts only searchable questions in "No match in the N free questions"', () => {
    expect(code).toContain('searchableCount(questions)');
    expect(code).not.toContain('${questions.length} free questions');
  });

  it('no "a Economics teacher": the link does not guess an article', () => {
    expect(code).not.toMatch(/Find a \{displaySubject\} teacher/);
    expect(code).toContain('Find {displaySubject} teachers');
  });

  it('sibling papers list undated papers last, as the index does', () => {
    expect(code).toContain("order('year', { ascending: false, nullsFirst: false })");
  });

  it('a missing paper renders the site NotFound page, not an in-app message', () => {
    expect(code).toContain('if (notFound) return <NotFound />;');
    expect(code).toContain('const notFound = !loading && !failed && !paper;');
    expect(code).not.toContain('We could not find that paper');
  });

  it('keeps loading and error distinct from not found', () => {
    expect(code).toContain("if (failed) {");
    expect(code).toContain('This paper did not load. Check your connection and try again.');
    expect(code).toContain('NOT_FOUND_TITLE');
  });

  it('never prints "School not recorded" or "property of" for a board or unknown source', () => {
    expect(code).not.toContain('{displaySchool(paper.school)}');
    expect(code).not.toContain("displaySchool(paper.school)} Class");
    expect(code).toContain('paperSourceName(paper.school)');
  });

  it('waits for the session before asking for the questions, and never shows the lock meanwhile', () => {
    expect(code).toContain('const { user, loading: authLoading } = useAuth();');
    expect(code).toContain('if (!id || authLoading || !paperOpen || paperId !== id) return;');
    expect(code).toContain('paper && !user && !authLoading && !loading');
  });

  it('the paper row loads at once and the visible count never holds the page up', () => {
    expect(code).toContain('loadPaperVisibleCount(id)');
    // Every loaded paper gets it, not only an open one, and the sign-in box waits for it (but never for ever).
    expect(code).toContain('if (!id || paperId !== id) return;');
    expect(code).toContain('!loading && seen?.id === paper.id');
    expect(code).toContain('COUNT_WAIT_MS);');
    // The questions are asked for only after the row says the paper is open.
    expect(code).toContain('const paperOpen = Boolean(paper && !paper.needsReview);');
  });

  it('typing in the search does not redraw every question', () => {
    expect(code).toContain('useDeferredValue(q)');
    expect(code).toContain('const QuestionCard = memo(');
  });

  it('the back arrow returns to the list the reader came from', () => {
    expect(code).toContain('readPaperBackFrom(location.state)');
    expect(code).toContain('navigate(-1)');
  });

  it('says 1 question and 1 chapter, and links teachers with class and board', () => {
    expect(code).toContain("countNoun(paper.questionCount, 'question')");
    expect(code).toContain("countNoun(chapters.length, 'chapter')");
    expect(code).toContain('paperTeacherPath(paper.subject, paper.cls, paper.board)');
  });

  it('the report confirmation timer is cleared with the form', () => {
    expect(code).toContain('window.clearTimeout(doneTimer.current)');
    expect(code).toContain('doneTimer.current = window.setTimeout(onDone, 1400)');
  });
});

describe('PaperReader', () => {
  const code = noComments(read('PaperReader.tsx'));

  it('uses siblingNeighbours so Previous is the older paper', () => {
    expect(code).toContain('siblingNeighbours(siblings, id)');
    expect(code).not.toContain('siblings[currentIndex - 1]');
  });

  it('only says the file is not uploaded once the server said so', () => {
    expect(code).toContain("fileState === 'loading'");
    expect(code).toContain("fileState === 'error'");
    expect(code).toContain('fileStateFrom(');
  });

  it('a dismissed share sheet does not fall through to a copied link', () => {
    expect(code).toContain('if (isShareDismissed(err)) return;');
  });
});
