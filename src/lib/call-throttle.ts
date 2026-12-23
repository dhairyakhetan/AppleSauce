/**
 * Runs a function at most once per `intervalMs`, however often it is asked.
 *
 *  - leading (default): the first ask runs at once; asks that follow inside the interval are folded into ONE
 *    trailing run at the end of the interval, so the last ask is never lost and the final state is always read.
 *  - leading: false: the first ask waits a full interval (a trailing run only). Used where the screen already
 *    shows the right number by arithmetic and the real read is only a check.
 *
 * Pure (no React); the clock and timers are injectable so it is tested without waiting.
 */

export interface ThrottleTimers {
  set: (cb: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
  now: () => number;
}

export interface CallThrottle {
  /** Ask for a run. */
  call: () => void;
  /** Run now if a trailing run is waiting. */
  flush: () => void;
  /** Drop a waiting trailing run. */
  cancel: () => void;
  /** True while a trailing run is waiting. */
  pending: () => boolean;
}

const realTimers: ThrottleTimers = {
  set: (cb, ms) => setTimeout(cb, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export function createCallThrottle(
  fn: () => void,
  intervalMs: number,
  opts: { leading?: boolean; timers?: ThrottleTimers } = {},
): CallThrottle {
  const leading = opts.leading !== false;
  const timers = opts.timers ?? realTimers;
  let timer: unknown = null;
  let lastRun: number | null = null;

  const run = () => {
    lastRun = timers.now();
    fn();
  };

  return {
    call() {
      // A trailing run is already on its way and will cover this ask.
      if (timer !== null) return;
      const wait = lastRun === null ? 0 : Math.max(0, lastRun + intervalMs - timers.now());
      if (leading && wait === 0) {
        run();
        return;
      }
      timer = timers.set(
        () => {
          timer = null;
          run();
        },
        leading ? wait : intervalMs,
      );
    },
    flush() {
      if (timer === null) return;
      timers.clear(timer);
      timer = null;
      run();
    },
    cancel() {
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
    pending: () => timer !== null,
  };
}
