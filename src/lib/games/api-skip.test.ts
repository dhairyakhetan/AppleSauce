/* Until games_pending.sql is run the live database has no `release_batch`: the site notices, hides Skip batch and Skip question, and
   sends Get questions without the skipped list (an argument that database doesn't take). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const sentTo = new Map<string, unknown>();
const answers = new Map<string, () => { data?: unknown; error?: { message: string } | null }>();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { schema: () => ({ rpc: async (name: string, args?: unknown) => { calls.push(name); sentTo.set(name, args); const a = answers.get(name); return a ? { data: null, error: null, ...a() } : { data: null, error: { message: `Could not find the function games.${name} in the schema cache` } }; } }) },
}));
const { forgetSkip, hasSkip, NOT_THERE, realGamesApi } = await import('./api');

beforeEach(() => { calls.length = 0; answers.clear(); forgetSkip(); });

describe('telling that a function is not there', () => {
  it('reads the database\'s words for a missing function or schema, and nothing else', () => {
    for (const m of ['Could not find the function games.claims_keepalive without parameters in the schema cache', 'function games.my_waiting() does not exist', 'schema "games" does not exist', 'PGRST202', 'Invalid schema: games']) {
      expect(NOT_THERE.test(m), m).toBe(m !== 'Invalid schema: games');
    }
    for (const m of ['Only people on the games team can approve questions.', 'permission denied for function claims_keepalive', 'Failed to fetch']) expect(NOT_THERE.test(m), m).toBe(false);
  });

});

describe('Skip batch and Skip question', () => {
  it('are off only when release_batch is missing; a refusal counts as there; asked once', async () => {
    expect(await hasSkip()).toBe(false);
    forgetSkip();
    answers.set('release_batch', () => ({ error: { message: 'Only people on the games team can approve questions.' } }));
    expect(await hasSkip()).toBe(true);
    calls.length = 0;
    await hasSkip();
    expect(calls).toEqual([]); // remembered
  });

  it('Get questions sends the skipped batches only to a database that can read them', async () => {
    answers.set('claim_batches', () => ({ data: { claimed: [], holding: [], next_board: null } }));
    await realGamesApi.claimBatches({ board: 'CBSE', grade: 10, subjects: [] }, 3, false, ['B1']);
    expect(calls).toEqual(['release_batch', 'claim_batches']);
    expect(sentTo.get('claim_batches')).not.toHaveProperty('p_skip'); // release_batch is missing here
    forgetSkip();
    answers.set('release_batch', () => ({ data: 0 }));
    await realGamesApi.claimBatches({ board: 'CBSE', grade: 10, subjects: [] }, 3, false, ['B1']);
    expect(sentTo.get('claim_batches')).toHaveProperty('p_skip', ['B1']);
  });
});
