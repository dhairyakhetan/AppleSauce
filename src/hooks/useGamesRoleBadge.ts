import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/lib/auth-context';
import type { GamesRole } from '@/lib/games/rows';

/**
 * The person's role on the games team, for the account menu's "Games team"
 * links: null when they aren't on it. Same caching as useIsHodBadge.
 *
 * NOT an authorisation check: every function in the `games` schema checks the
 * team list itself. Any failure counts as "not on the team" (no link), which is
 * also what happens until the `games` schema is installed. No retries: a
 * failure only hides a link.
 */
export function useGamesRoleBadge(): GamesRole | null {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const { data } = useQuery({
    queryKey: ['chrome', 'games-role', userId],
    enabled: Boolean(userId),
    // someone with no role is almost never given one while the page is open: that answer is kept for hours; a role is checked again sooner
    staleTime: (query) => (query.state.data === null ? 6 * 60 * 60 * 1000 : 30 * 60 * 1000),
    gcTime: 6 * 60 * 60 * 1000,
    retry: false,
    // signed in with a password ('reauth'): no link; the page itself explains if they go there
    // The games code is loaded only for someone signed in: this hook is in every page's menu.
    queryFn: async () => { const { realGamesApi } = await import('@/lib/games/api'); const r = await realGamesApi.myRole(); return r === 'reauth' ? null : r; },
  });

  return data ?? null;
}
