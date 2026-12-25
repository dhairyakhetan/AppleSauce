/**
 * The query function for the checker's list of papers (['verifier-papers', scope]).
 *
 * The list is the slow call; the hints (questions waiting, who handed a paper out) only decorate it. On the first load
 * the plain rows are put in the cache the moment the list answers, so the screen draws the papers and the hints fill
 * in when they arrive. A read that already has rows on screen keeps them (hints included) until the whole answer is back,
 * so nothing blinks.
 */

import type { QueryClient } from '@tanstack/react-query';
import type { CheckerApi } from '@/lib/checker-api';
import type { MyPaper } from '@/lib/verifier-papers';

/** The list of papers is reused for this long before it is read again (an answer, Undo or an HOD action still mark it out of date at once). */
export const PAPERS_STALE_MS = 30_000;

export function papersReader(
  api: Pick<CheckerApi, 'myPapers' | 'myPapersProgressive'>,
  qc: Pick<QueryClient, 'getQueryData' | 'setQueryData'>,
  scope: string,
): () => Promise<MyPaper[]> {
  const key = ['verifier-papers', scope] as const;
  return async () => {
    const progressive = api.myPapersProgressive;
    if (!progressive) return api.myPapers();
    // Never read the query's abort signal here. Reading it makes React Query cancel this read when the list closes, and
    // because the plain rows were already put in the cache it then files the list as failed: "Could not load your
    // papers" over a list that did load. The check below is enough to keep an old read from replacing newer rows.
    return progressive((rows) => {
      if (qc.getQueryData(key) === undefined) qc.setQueryData(key, rows);
    });
  };
}
