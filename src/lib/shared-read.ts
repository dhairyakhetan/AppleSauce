/* One read, shared by everyone who asks for it.

   Several screens need the same small list on the same page load: the paused
   teachers (footer count, search, home, profile rails) and the submitted papers
   (search, library, results, school pages). Each used to send its own request,
   so one page load asked the database the same question three or four times.

   `sharedRead` keeps one answer for `ttlMs` and hands it to every caller,
   including callers that arrive while the first request is still on its way.
   A failure is never kept: every waiting caller sees the error, and the next
   call really tries again. */

export interface SharedRead<T> {
  (): Promise<T>;
  /** Forget the kept answer, so the next call reads again. */
  reset: () => void;
}

export function sharedRead<T>(
  read: () => Promise<T>,
  ttlMs: number,
  now: () => number = Date.now,
): SharedRead<T> {
  let kept: { at: number; promise: Promise<T> } | null = null;

  const load = (() => {
    if (kept && now() - kept.at < ttlMs) return kept.promise;
    const mine = {
      at: now(),
      promise: read().catch((err: unknown) => {
        // Only forget OUR attempt: a newer read may already have replaced it.
        if (kept === mine) kept = null;
        throw err;
      }),
    };
    kept = mine;
    return mine.promise;
  }) as SharedRead<T>;

  load.reset = () => {
    kept = null;
  };
  return load;
}
