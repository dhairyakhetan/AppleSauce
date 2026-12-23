import { describe, expect, it } from 'vitest';
import { createCallThrottle, type ThrottleTimers } from '@/lib/call-throttle';

/** A clock the test moves by hand; timers fire when it reaches them. */
function fakeClock() {
  let t = 1_000;
  let nextId = 1;
  const waiting = new Map<number, { at: number; cb: () => void }>();
  const timers: ThrottleTimers = {
    now: () => t,
    set: (cb, ms) => {
      const id = nextId++;
      waiting.set(id, { at: t + ms, cb });
      return id;
    },
    clear: (h) => void waiting.delete(h as number),
  };
  const advance = (ms: number) => {
    const target = t + ms;
    for (;;) {
      const due = [...waiting.entries()].filter(([, w]) => w.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      waiting.delete(due[0]);
      t = due[1].at;
      due[1].cb();
    }
    t = target;
  };
  return { timers, advance };
}

describe('createCallThrottle, leading and trailing', () => {
  it('runs the first ask at once', () => {
    const c = fakeClock();
    let runs = 0;
    const th = createCallThrottle(() => void (runs += 1), 10_000, { timers: c.timers });
    th.call();
    expect(runs).toBe(1);
  });

  it('folds a burst inside the interval into one trailing run at its end', () => {
    const c = fakeClock();
    let runs = 0;
    const th = createCallThrottle(() => void (runs += 1), 10_000, { timers: c.timers });
    th.call();
    c.advance(1_000);
    th.call();
    th.call();
    c.advance(1_000);
    th.call();
    expect(runs).toBe(1);
    expect(th.pending()).toBe(true);
    c.advance(7_999);
    expect(runs).toBe(1);
    c.advance(1);
    expect(runs).toBe(2);
    expect(th.pending()).toBe(false);
  });

  it('always ends with a read after the last ask, so the final numbers are right', () => {
    const c = fakeClock();
    const at: number[] = [];
    const th = createCallThrottle(() => void at.push(c.timers.now()), 10_000, { timers: c.timers });
    for (let i = 0; i < 20; i += 1) {
      th.call();
      c.advance(1_500);
    }
    c.advance(10_000);
    // Never two runs closer than the interval, and the last run came after the last ask.
    for (let i = 1; i < at.length; i += 1) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(10_000);
    expect(at[at.length - 1]).toBeGreaterThanOrEqual(1_000 + 19 * 1_500);
  });

  it('runs a late ask at once when the interval has passed', () => {
    const c = fakeClock();
    let runs = 0;
    const th = createCallThrottle(() => void (runs += 1), 10_000, { timers: c.timers });
    th.call();
    c.advance(10_000);
    th.call();
    expect(runs).toBe(2);
  });

  it('flush runs a waiting trailing run now, cancel drops it', () => {
    const c = fakeClock();
    let runs = 0;
    const th = createCallThrottle(() => void (runs += 1), 10_000, { timers: c.timers });
    th.call();
    th.call();
    th.flush();
    expect(runs).toBe(2);
    th.call();
    expect(th.pending()).toBe(true);
    th.cancel();
    c.advance(20_000);
    expect(runs).toBe(2);
    th.flush();
    expect(runs).toBe(2);
  });
});

describe('createCallThrottle, trailing only', () => {
  it('waits a full interval for the first run and reads once for a burst', () => {
    const c = fakeClock();
    let runs = 0;
    const th = createCallThrottle(() => void (runs += 1), 30_000, { leading: false, timers: c.timers });
    th.call();
    expect(runs).toBe(0);
    c.advance(10_000);
    th.call();
    th.call();
    c.advance(19_999);
    expect(runs).toBe(0);
    c.advance(1);
    expect(runs).toBe(1);
    th.call();
    c.advance(30_000);
    expect(runs).toBe(2);
  });
});
