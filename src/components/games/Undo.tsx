import { useState, useSyncExternalStore } from 'react';
import { Undo2, X } from 'lucide-react';
import { useIsChromelessRoute } from '@/components/layout/AppShell';
import { useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useLatch } from './helpers';
import './games.css';

/*
 * Undo on the games pages: ONE bar along the bottom, for the LAST change only (20 December 2026, owner: "just undo the last
 * change, no need to keep the rest"). A new change takes the bar over: the one before it is kept for good and its Undo goes
 * (approving the next question ends the last one's Undo). The time stops only while the keyboard is on the bar (a click on
 * it never stops it: a bar that stayed after a click felt broken); the line along its foot shows how long is left. The
 * cross closes it, keeping the change.
 */

export const UNDO_MS = 4000;

interface Entry {
  id: number;
  what: string;
  restore: () => void;
  /** Called once the change is kept: its time ran out, the bar was closed, or `keepUndo` was called. */
  kept?: () => void;
  /** When it goes (moved on by any pause). */
  until: number;
}

interface State { entries: Entry[]; paused: boolean }

let state: State = { entries: [], paused: false };
let pausedAt = 0;
let timer = 0;
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
  schedule();
}

function schedule() {
  window.clearTimeout(timer);
  if (state.paused || !state.entries.length) return;
  const soonest = Math.min(...state.entries.map((e) => e.until));
  timer = window.setTimeout(expire, Math.max(0, soonest - Date.now()));
}

function expire() {
  const now = Date.now();
  const gone = state.entries.filter((e) => e.until <= now + 20);
  if (!gone.length) { schedule(); return; }
  set({ entries: state.entries.filter((e) => !gone.includes(e)) });
  for (const e of gone) e.kept?.();
}

/** "Undo" for a few seconds after an action, instead of asking "are you sure?". `kept` runs once it can no longer be
 * undone. Gives back an id for `keepUndo`. A change already on the bar is kept at once: only the last can be undone. */
export function offerUndo(what: string, restore: () => void, kept?: () => void): number {
  const id = nextId++;
  const before = state.entries;
  set({ entries: [{ id, what, restore, kept, until: Date.now() + UNDO_MS }], paused: false });
  for (const e of before) e.kept?.();
  return id;
}

/** Takes one change off the bar now, as kept (its Undo no longer makes sense). */
export function keepUndo(id: number) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return;
  set({ entries: state.entries.filter((x) => x !== e) });
  e.kept?.();
}

function undoLatest() {
  const e = state.entries.at(-1);
  if (!e) return;
  set({ entries: [], paused: false });
  e.restore();
}

function closeAll() {
  const all = state.entries;
  set({ entries: [], paused: false });
  for (const e of all) e.kept?.();
}

function pause(on: boolean) {
  if (on === state.paused) return;
  if (on) pausedAt = Date.now();
  else {
    const away = Date.now() - pausedAt;
    state = { ...state, entries: state.entries.map((e) => ({ ...e, until: e.until + away })) };
  }
  set({ paused: on });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;

/** The bar itself: put once on the games page. */
export function UndoBar() {
  const { entries, paused } = useSyncExternalStore(subscribe, snapshot, snapshot);
  const top = entries.at(-1);
  // the last change stays written on the bar while it slides away
  const shown = useLatch(top);
  // where the site's own messages sit: clear of the bottom nav on a phone
  const chromeless = useIsChromelessRoute();
  const wide = useMediaQuery('(min-width: 1024px)');
  const low = chromeless || wide;
  const tab = top ? 0 : -1;

  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-3" style={{ bottom: `calc(${low ? 24 : 96}px + env(safe-area-inset-bottom, 0px))` }}>
      <div
        data-undo-bar
        data-state={top ? 'open' : 'closed'}
        aria-hidden={!top || undefined}
        onFocus={(e) => { if ((e.target as HTMLElement).matches(':focus-visible')) pause(true); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) pause(false); }}
        className={cn(
          'relative flex w-[356px] max-w-[calc(100vw_-_24px)] items-center gap-2 overflow-hidden rounded-[20px] bg-panel py-2 pl-4 pr-2 text-[14px] font-semibold text-[#FCFAF7] shadow-popover',
          'transition-[opacity,translate,scale] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity',
          top ? 'pointer-events-auto translate-y-0 scale-100 opacity-100' : 'translate-y-3 scale-95 opacity-0',
        )}
      >
        <p role="status" className="min-w-0 flex-1 py-1.5">
          <span key={shown?.id} className="block animate-[games-undo-in_200ms_cubic-bezier(0.23,1,0.32,1)] motion-reduce:animate-none">{shown ? `${shown.what}.` : ''}</span>
        </p>
        <button type="button" tabIndex={tab} onClick={(e) => { e.currentTarget.blur(); undoLatest(); }} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.12] px-3 text-[13px] font-bold active:scale-press-small">
          <Undo2 className="size-4" aria-hidden /> Undo
        </button>
        <button type="button" tabIndex={tab} onClick={(e) => { e.currentTarget.blur(); closeAll(); }} aria-label="Close, keeping the changes" className="grid size-9 shrink-0 place-items-center rounded-full text-[#FCFAF7]/70 hover:bg-white/[0.12] active:scale-press-small">
          <X className="size-4" aria-hidden />
        </button>
        {top && <TimeLeft key={top.id} until={top.until} paused={paused} />}
      </div>
    </div>
  );
}

/** The line along the bar's foot: how long the change shown can still be undone. It stops while the bar is paused (its end
 * moves on by as much). */
function TimeLeft({ until, paused }: { until: number; paused: boolean }) {
  const [gone] = useState(() => UNDO_MS - Math.max(0, until - Date.now()));
  return (
    <span
      aria-hidden
      className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-white/25 motion-reduce:hidden"
      style={{ animation: `games-undo-time ${UNDO_MS}ms linear ${-gone}ms forwards`, animationPlayState: paused ? 'paused' : 'running' }}
    />
  );
}
