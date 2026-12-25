import { lazy, Suspense } from 'react';

import { useUpdatesViewer } from '@/hooks/useUpdatesViewer';

const WhatsNewPopup = lazy(() => import('@/components/updates/WhatsNewPopup'));

/* The pop-up brings every update note with it (about 20 kB) and only HODs and admins
   ever see it. Asking who is here first keeps that download off everyone else. */
export default function WhatsNewHost() {
  const { isHod } = useUpdatesViewer();
  if (!isHod) return null;
  return (
    <Suspense fallback={null}>
      <WhatsNewPopup />
    </Suspense>
  );
}
