import { useMemo } from 'react';

import { useIsAdminBadge } from '@/hooks/useIsAdminBadge';
import { useIsCheckerBadge } from '@/hooks/useIsCheckerBadge';
import { useIsHodBadge } from '@/hooks/useIsHodBadge';
import { useIsTeacherReviewerBadge } from '@/hooks/useIsTeacherReviewerBadge';
import { useGamesRoleBadge } from '@/hooks/useGamesRoleBadge';
import { isDummyMode } from '@/lib/dummy-mode';
import type { Viewer } from '@/lib/site-updates';

/** Who is reading /updates, for showing or hiding staff entries. Display only (see site-updates.ts):
 *  the same cached role checks the account menu uses. Signed out, every check is false. A test build's dummy
 *  mode counts as an HOD (as the menu shows Games there), so staff entries and the line of news can be previewed;
 *  dummy mode is compiled out of the live site. */
export function useUpdatesViewer(): Viewer {
  const isAdmin = useIsAdminBadge();
  const isHod = useIsHodBadge();
  const isChecker = useIsCheckerBadge();
  const isReviewer = useIsTeacherReviewerBadge();
  const gamesRole = useGamesRoleBadge();
  const dummy = isDummyMode();
  return useMemo(
    () => ({
      isHod: dummy || isHod || isAdmin,
      isTeam: dummy || isAdmin || isHod || isChecker || isReviewer || gamesRole != null,
    }),
    [dummy, isAdmin, isHod, isChecker, isReviewer, gamesRole],
  );
}
