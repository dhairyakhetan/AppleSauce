import { useLayoutEffect } from 'react';
import { releasePrerender } from '@/lib/prerender-handoff';

/** Placed beside the app's shell, outside the routes' Suspense: it commits together with the header, so the prerendered page goes in the very frame the app appears. */
export function AppReady() {
  useLayoutEffect(() => {
    releasePrerender();
  }, []);
  return null;
}
