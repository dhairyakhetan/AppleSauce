import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { sessionRecording } from '@/lib/session-recording';

/** Starts page-visit recording on public pages and stops it on staff screens. Renders nothing. */
export function SessionRecordingGate() {
  const { pathname } = useLocation();
  useEffect(() => {
    sessionRecording.update(pathname);
  }, [pathname]);
  return null;
}
