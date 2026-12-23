/* The text block above the footer links ("Find the best teachers for you"),
   read from `page_content`.

   Each question the footer can ask (this exact page, then this subject on its
   own, then the general text) is asked of the database ONCE and the answer is
   kept: a route change while the first request is still on its way joins that
   request, the general text is kept for every page that falls back to it, and a
   failed read is never kept, so the next visit tries again. */

export interface PageContent {
  id: string;
  page_type: 'general' | 'subject' | 'board' | 'subject_board';
  subject_slug: string | null;
  board_slug: string | null;
  heading: string;
  short_content: string | null;
  full_content: string;
}

/** One question: which kind of row, for which subject and board (null or absent means "not asked about"). */
export interface PageContentAsk {
  pageType: PageContent['page_type'];
  subjectSlug?: string | null;
  boardSlug?: string | null;
}

export const DEFAULT_PAGE_CONTENT: PageContent = {
  id: 'default',
  page_type: 'general',
  subject_slug: null,
  board_slug: null,
  heading: 'Find the best teachers for you',
  short_content: null,
  full_content:
    'Whether you need help with Mathematics, Science, English, Commerce, or any other subject, our verified teachers are here to help you succeed. All teachers on our platform have been verified and come with student reviews to help you make an informed decision.',
};

const BOARD_PATH_SLUGS: Record<string, string> = {
  '/cbse-ncert-tuition-teachers-in-kolkata': 'cbse',
  '/icse-tuition-teachers-in-kolkata': 'icse',
  '/igcse-tuition-teachers-in-kolkata': 'igcse',
  '/international-board-tuition-teachers-in-kolkata': 'ib',
  '/state-board-tuition-teachers-in-kolkata': 'state',
};

/** The subject and board a route is about. A board named in the address (?filter_boards=ICSE) wins over the path's. */
export function footerTargets(
  pathname: string,
  filterBoards: string,
): { subjectSlug: string | null; boardSlug: string | null } {
  let subjectSlug: string | null = null;
  let boardSlug: string | null = BOARD_PATH_SLUGS[pathname] ?? null;
  if (!boardSlug && pathname !== '/all-tuition-teachers-in-kolkata') {
    const m = pathname.match(/^\/([^-]+)-tuition-teachers-in-kolkata/);
    if (m) subjectSlug = m[1].toLowerCase();
  }
  const fromUrl = filterBoards.split(',')[0]?.trim();
  if (fromUrl) boardSlug = fromUrl.toLowerCase();
  return { subjectSlug, boardSlug };
}

/** The pages that carry no footer text of their own (teacher profiles bring theirs). */
export function footerHasNoText(pathname: string): boolean {
  return pathname.startsWith('/tuition-teachers/');
}

export function footerRouteKey(pathname: string, filterBoards: string): string {
  return `${pathname}|${filterBoards}`;
}

export interface FooterContentLoader {
  /** The text for a route; never rejects (a failed read gives the default text, which is not kept). */
  load: (pathname: string, filterBoards: string) => Promise<PageContent>;
  /** The kept text for a route, if it has already been read. */
  peek: (pathname: string, filterBoards: string) => PageContent | undefined;
  /** Forget everything kept (tests). */
  reset: () => void;
}

export function createFooterContentLoader(
  /** Reads the matching rows; rejects when the request fails. */
  read: (ask: PageContentAsk) => Promise<PageContent[]>,
  /** Told about a failed fallback read (the loader carries on without it). */
  onFallbackError: (context: string, error: unknown) => void = () => {},
): FooterContentLoader {
  const answers = new Map<string, Promise<PageContent | null>>();
  const routes = new Map<string, PageContent>();

  /* One request per question. A failure is dropped from the map the moment it
     happens, so only a good answer (including "no such row") is ever kept. */
  const ask = (q: PageContentAsk): Promise<PageContent | null> => {
    const key = `${q.pageType}|${q.subjectSlug ?? ''}|${q.boardSlug ?? ''}`;
    const kept = answers.get(key);
    if (kept) return kept;
    const mine: Promise<PageContent | null> = read(q).then(
      (rows) => rows[0] ?? null,
      (err: unknown) => {
        if (answers.get(key) === mine) answers.delete(key);
        throw err;
      },
    );
    answers.set(key, mine);
    return mine;
  };

  const askOrNull = async (context: string, q: PageContentAsk): Promise<PageContent | null> => {
    try {
      return await ask(q);
    } catch (err) {
      onFallbackError(context, err);
      return null;
    }
  };

  const load = async (pathname: string, filterBoards: string): Promise<PageContent> => {
    const routeKey = footerRouteKey(pathname, filterBoards);
    const kept = routes.get(routeKey);
    if (kept) return kept;

    const { subjectSlug, boardSlug } = footerTargets(pathname, filterBoards);
    const first: PageContentAsk =
      subjectSlug && boardSlug
        ? { pageType: 'subject_board', subjectSlug, boardSlug }
        : boardSlug
          ? { pageType: 'board', boardSlug }
          : subjectSlug
            ? { pageType: 'subject', subjectSlug }
            : { pageType: 'general' };

    let found: PageContent | null;
    try {
      found = await ask(first);
    } catch {
      return DEFAULT_PAGE_CONTENT;
    }
    if (!found && subjectSlug && boardSlug) {
      found = await askOrNull('footer.subject', { pageType: 'subject', subjectSlug });
    }
    if (!found && first.pageType !== 'general') {
      found = await askOrNull('footer.general', { pageType: 'general' });
    }
    if (!found) return DEFAULT_PAGE_CONTENT;
    routes.set(routeKey, found);
    return found;
  };

  return {
    load,
    peek: (pathname, filterBoards) => routes.get(footerRouteKey(pathname, filterBoards)),
    reset: () => {
      answers.clear();
      routes.clear();
    },
  };
}
