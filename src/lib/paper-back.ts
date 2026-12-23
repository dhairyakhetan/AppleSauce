import { useLocation } from 'react-router-dom';

/* Where a paper's back arrow goes.

   The paper cards pass the page they sit on (path and search, so the filters
   come with it) in the link's state. The paper page reads it back: with it, the
   arrow is a real Back, and the reader lands on the same results at the same
   place; without it (a shared link, a search result) the arrow goes to the
   library. */
export interface PaperBackState {
  from: string;
}

/** The state a paper link carries. */
export function paperBackState(where: { pathname: string; search?: string }): PaperBackState {
  return { from: `${where.pathname}${where.search ?? ''}` };
}

/** The page the reader came from, or null when the link did not say. Only our own paths count. */
export function readPaperBackFrom(state: unknown): string | null {
  const from = (state as { from?: unknown } | null | undefined)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : null;
}

/** For a card that links to a paper: the state to put on that link. */
export function usePaperLinkState(): PaperBackState {
  return paperBackState(useLocation());
}
