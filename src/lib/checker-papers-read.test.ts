import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { PAPERS_STALE_MS, papersReader } from '@/lib/checker-papers-read';
import type { MyPaper } from '@/lib/verifier-papers';

/* The list of papers is drawn as soon as the list itself answers; the hints fill in after. */

const row = (id: string, over: Partial<MyPaper> = {}) => ({ paper_id: id, assignment_id: 1, ...over }) as unknown as MyPaper;

describe('papersReader', () => {
  it('first load: the plain rows are in the cache before the hints are back, then the full answer replaces them', async () => {
    const qc = new QueryClient();
    const plain = [row('p1')];
    const full = [row('p1', { held_back: 2 })];
    let releaseHints: () => void = () => undefined;
    const progressive = vi.fn(async (onRows?: (rows: MyPaper[]) => void) => {
      onRows?.(plain);
      await new Promise<void>((r) => (releaseHints = r));
      return full;
    });
    const read = papersReader({ myPapers: vi.fn(), myPapersProgressive: progressive } as never, qc, 'live');
    const pending = read();
    await Promise.resolve();
    expect(qc.getQueryData(['verifier-papers', 'live'])).toBe(plain);
    releaseHints();
    expect(await pending).toBe(full);
  });

  it('a read that already has rows on screen does not swap them for plain ones', async () => {
    const qc = new QueryClient();
    const shown = [row('p1', { held_back: 2 })];
    qc.setQueryData(['verifier-papers', 'live'], shown);
    const read = papersReader(
      { myPapers: vi.fn(), myPapersProgressive: async (onRows?: (rows: MyPaper[]) => void) => (onRows?.([row('p1')]), [row('p1', { held_back: 2 })]) } as never,
      qc,
      'live',
    );
    await read();
    expect(qc.getQueryData(['verifier-papers', 'live'])).toBe(shown);
  });

  it('leaving the list before the hints are back does not leave it marked as failed', async () => {
    // 24 Dec 2026: the papers were drawn, the checker opened one, came back, and read "Could not load your papers".
    const qc = new QueryClient();
    let releaseHints: () => void = () => undefined;
    const progressive = async (onRows?: (rows: MyPaper[]) => void) => {
      onRows?.([row('p1')]);
      await new Promise<void>((r) => (releaseHints = r));
      return [row('p1', { held_back: 2 })];
    };
    const key = ['verifier-papers', 'live'];
    const observer = new QueryObserver(qc, { queryKey: key, queryFn: papersReader({ myPapers: vi.fn(), myPapersProgressive: progressive } as never, qc, 'live'), retry: false });
    const leave = observer.subscribe(() => undefined);
    await vi.waitFor(() => expect(qc.getQueryData(key)).toEqual([row('p1')]));
    leave();
    await Promise.resolve();
    expect(qc.getQueryState(key)?.status).toBe('success');
    releaseHints();
    await vi.waitFor(() => expect(qc.getQueryData(key)).toEqual([row('p1', { held_back: 2 })]));
    expect(qc.getQueryState(key)).toMatchObject({ status: 'success', error: null });
  });

  it('without the progressive read (the practice fake) it is the plain list', async () => {
    const qc = new QueryClient();
    const myPapers = vi.fn(async () => [row('p1')]);
    expect(await papersReader({ myPapers } as never, qc, 'dummy')()).toEqual([row('p1')]);
    expect(qc.getQueryData(['verifier-papers', 'dummy'])).toBeUndefined();
  });
});

describe('the three readers of the list of papers share one 30 second window', () => {
  it('Checker.tsx and VerifyScreen.tsx use PAPERS_STALE_MS and no longer ask again on every visit', () => {
    expect(PAPERS_STALE_MS).toBe(30_000);
    const page = readFileSync('src/pages/Checker.tsx', 'utf8');
    const screen = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');
    expect(page.match(/staleTime: PAPERS_STALE_MS/g)).toHaveLength(2);
    expect(page).not.toMatch(/queryKey: \['verifier-papers', scope\][^}]*staleTime: 0/);
    expect(page).not.toMatch(/queryKey: \['verifier-papers', scope\][^}]*refetchOnMount: 'always'/);
    expect(screen).toContain('staleTime: PAPERS_STALE_MS');
  });

  it('answers still mark the list out of date at once, so the next visit reads it', () => {
    const screen = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');
    expect(screen).toContain("qc.invalidateQueries({ queryKey: ['verifier-papers', scope], refetchType: 'none' })");
  });
});

describe('the waiting-answers box on My papers reads the lists once after a run of answers', () => {
  it('its ack triggers a settle timer, not four reads', () => {
    const page = readFileSync('src/pages/Checker.tsx', 'utf8');
    expect(page).toContain('onAck: () => settle.trigger(),');
    expect(page).toContain('WAITING_ACK_SETTLE_MS = 2000');
  });
});

describe('the verify screen reads the next questions and the counters sparingly', () => {
  const screen = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');

  it('skips the peek when two questions are already warm after the current one', () => {
    expect(screen).toContain('warmAhead(pid, question.ord)');
    expect(screen).toContain('if (ahead.length >= WARM_ENOUGH)');
  });

  it('counts its own answers on screen and reads the real number later, not after every answer', () => {
    expect(screen).toContain('countOwnAnswer(entry);');
    expect(screen).toContain('{ leading: false }');
    // The one place that reads at once is the end of a paper and Undo.
    expect(screen.match(/invalidateStats\(true\)/g)).toHaveLength(2);
  });

  it('drafts are kept under the person', () => {
    expect(screen).toContain('draftScope(scope, userId)');
  });
});
