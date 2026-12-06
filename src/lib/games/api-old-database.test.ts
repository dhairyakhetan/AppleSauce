/* A database that hasn't had supabase/games/games_update.sql must not break the pages: the site notices that the update's functions
   aren't there and uses the older ones, hides what needs the update, and never calls what isn't there. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const answers = new Map<string, () => { data?: unknown; error?: { message: string } | null }>();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { schema: () => ({ rpc: async (name: string) => { calls.push(name); const a = answers.get(name); return a ? { data: null, error: null, ...a() } : { data: null, error: { message: `Could not find the function games.${name} in the schema cache` } }; } }) },
}));
const { forgetUpdate, hasUpdate, NOT_THERE, realGamesApi } = await import('./api');

const q = (id: string, status: string) => ({ question_id: id, batch_id: `B${id}`, status, chapter_id: 'CBSE10SCI01', chapter: 'Chemical Reactions', question: `Q ${id}`, answer: 'A', sent_at: '2026-12-01T00:00:00Z', reviewed_at: null });
beforeEach(() => { calls.length = 0; answers.clear(); forgetUpdate(); });

describe('telling that the update is not there', () => {
  it('reads the database\'s words for a missing function or schema, and nothing else', () => {
    for (const m of ['Could not find the function games.claims_keepalive without parameters in the schema cache', 'function games.my_waiting() does not exist', 'schema "games" does not exist', 'PGRST202', 'Invalid schema: games']) {
      expect(NOT_THERE.test(m), m).toBe(m !== 'Invalid schema: games');
    }
    for (const m of ['Only people on the games team can approve questions.', 'permission denied for function claims_keepalive', 'Failed to fetch']) expect(NOT_THERE.test(m), m).toBe(false);
  });

  it('is "no" only when the function is missing; a refusal or a lost connection counts as "yes" and is asked again', async () => {
    expect(await hasUpdate()).toBe(false);
    forgetUpdate();
    answers.set('claims_keepalive', () => ({ error: { message: 'permission denied for function claims_keepalive' } }));
    expect(await hasUpdate()).toBe(true);
    forgetUpdate();
    calls.length = 0;
    answers.set('claims_keepalive', () => ({ data: [] }));
    expect(await hasUpdate()).toBe(true);
    await hasUpdate();
    expect(calls).toEqual(['claims_keepalive']); // asked once, then remembered
  });
});

describe('with the update missing', () => {
  it('Approve shows what is waiting from the older functions, and the rejected ones from the same list', async () => {
    answers.set('hod_questions', () => ({ data: [q('1', 'pending'), q('2', 'rejected'), q('3', 'pending')] }));
    const waiting = await realGamesApi.loadMine();
    expect(waiting.questions.map((x) => x.id)).toEqual(['1', '3']);
    expect(calls).not.toContain('my_waiting');
    const rejected = await realGamesApi.loadDecided('rejected');
    expect(rejected.questions.map((x) => x.id)).toEqual(['2']);
    expect((await realGamesApi.loadDecided('rejected', rejected.questions[0])).questions).toEqual([]); // no more pages
  });

  it('approved ones come from hod_approved, a page at a time', async () => {
    answers.set('hod_approved', () => ({ data: [q('9', 'approved')] }));
    expect((await realGamesApi.loadDecided('approved')).questions.map((x) => x.id)).toEqual(['9']);
    expect(calls).toContain('hod_approved');
    expect(calls).not.toContain('my_decided');
  });

  it('Get questions says it is not set up, and the holds, the release and the team numbers are not asked for', async () => {
    await expect(realGamesApi.claimBatches({ board: 'CBSE', grade: 10, subjects: [] })).rejects.toThrow(/Get questions isn't set up on the database yet/);
    expect(await realGamesApi.keepClaims()).toEqual([]);
    await realGamesApi.releaseClaims();
    expect(await realGamesApi.loadTeamActivity()).toEqual([]);
    expect(calls.filter((c) => ['claim_batches', 'claims_keepalive', 'release_claims', 'team_activity'].includes(c))).toEqual(['claims_keepalive']); // only the one question that found out
  });

  it('what does not need the update is asked for as always', async () => {
    answers.set('bank', () => ({ data: [q('5', 'approved')] }));
    answers.set('catalog', () => ({ data: [] }));
    expect((await realGamesApi.loadQuestionBank()).map((x) => x.id)).toEqual(['5']);
    await realGamesApi.loadCatalog();
    expect(calls).toEqual(['bank', 'catalog']);
  });
});

describe('with the update installed', () => {
  it('uses the new functions and not the old ones', async () => {
    answers.set('claims_keepalive', () => ({ data: [] }));
    answers.set('my_waiting', () => ({ data: [q('1', 'pending')] }));
    answers.set('my_decided', () => ({ data: [q('2', 'approved')] }));
    expect((await realGamesApi.loadMine()).questions.map((x) => x.id)).toEqual(['1']);
    expect((await realGamesApi.loadDecided('approved')).questions.map((x) => x.id)).toEqual(['2']);
    expect(calls).not.toContain('hod_questions');
    expect(calls).not.toContain('hod_approved');
  });
});
