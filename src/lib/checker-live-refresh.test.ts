import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shouldAskForQuestionsAgain } from '@/lib/checker-live-refresh';

describe('the finished screen does not ask for the next question again', () => {
  it('my own answer on this paper is not a reason', () => {
    expect(shouldAskForQuestionsAgain({ paperId: 'p1', actorUserId: 'me' }, 'p1', 'me')).toBe(false);
  });

  it('activity on another paper is not a reason', () => {
    expect(shouldAskForQuestionsAgain({ paperId: 'p2', actorUserId: 'someone' }, 'p1', 'me')).toBe(false);
  });

  it('someone else acting on this paper, or an action with no paper named, still is', () => {
    expect(shouldAskForQuestionsAgain({ paperId: 'p1', actorUserId: 'someone' }, 'p1', 'me')).toBe(true);
    expect(shouldAskForQuestionsAgain({ paperId: null, actorUserId: null }, 'p1', 'me')).toBe(true);
  });

  it('the screen uses it in the nothing-open branch, and my answer\'s own "nothing next" is not read again', () => {
    const src = readFileSync('src/components/checker/VerifyScreen.tsx', 'utf8');
    expect(src).toMatch(/!question && !submitting && !advancing && pendingHere === 0 && shouldAskForQuestionsAgain\(event, paperId, userId\)/);
    // The counters are no longer read for other people's activity.
    const handler = src.slice(src.indexOf('const refreshCounters = useLiveRefresh'), src.indexOf('usePaperReviewChannel({'));
    expect(handler).not.toContain('invalidateStats');
    expect(handler).not.toContain('statsRead');
  });
});
