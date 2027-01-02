import { lazy, Suspense } from 'react';

import type { StaffTeam } from '@/lib/site-updates';

/* The line brings every update note with it (about 20 kB), so it loads on its own, after the screen it sits on. */
const WhatsNewLine = lazy(() => import('@/components/updates/WhatsNewLine'));

export function TeamNews({ team }: { team: StaffTeam }) {
  return (
    <Suspense fallback={null}>
      <WhatsNewLine team={team} />
    </Suspense>
  );
}
