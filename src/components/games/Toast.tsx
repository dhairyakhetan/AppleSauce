import { useSyncExternalStore } from 'react';
import { useIsChromelessRoute } from '@/components/layout/AppShell';
import { useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useLatch } from './helpers';
import './games.css';

/* A short message in a small popup at the bottom, where the Undo bar sits, that goes by itself ("Copied 300 rejected
   questions"; owner, 25 December 2026). One at a time: a new one takes the old one's place. */

const SHOW_MS = 3500;
let state: { id: number; text: string } | null = null;
let next = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(text: string) {
  state = { id: ++next, text };
  clearTimeout(timer);
  timer = setTimeout(() => { state = null; emit(); }, SHOW_MS);
  emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;

/** The popup itself: put once on the games page. */
export function ToastBar() {
  const now = useSyncExternalStore(subscribe, snapshot, snapshot);
  const shown = useLatch(now);
  const chromeless = useIsChromelessRoute();
  const wide = useMediaQuery('(min-width: 1024px)');
  const low = chromeless || wide;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[61] flex justify-center px-3" style={{ bottom: `calc(${low ? 24 : 96}px + env(safe-area-inset-bottom, 0px))` }}>
      <p role="status" aria-live="polite" data-toast data-state={now ? 'open' : 'closed'}
        className={cn(
          'max-w-[calc(100vw_-_24px)] rounded-[20px] bg-panel px-4 py-2.5 text-center text-[14px] font-semibold text-[#FCFAF7] shadow-popover',
          'transition-[opacity,translate,scale] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity',
          now ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-3 scale-95 opacity-0',
        )}>
        {shown?.text ?? ''}
      </p>
    </div>
  );
}
