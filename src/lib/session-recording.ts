import { isStaffPath } from '@/lib/staff-routes';

/* Page-visit recording (Microsoft Clarity) runs on the public pages only.

   The tag used to be an inline script in index.html, so it started on every
   address, including the staff screens (checker, HOD desk, admin, teacher
   review, games). It now starts from the app once the visitor is on a public
   page, is never started on a staff page, and is stopped if the visitor moves
   from a public page into one (and started again when they come back). Google
   Analytics is untouched. The list of staff screens is lib/staff-routes.ts. */

export const CLARITY_PROJECT_ID = 'v09iidl5f4';

export interface RecordingDeps {
  /** Loads the tag for the first time. */
  inject: () => void;
  /** Tells the loaded tag to stop or start recording. */
  command: (name: 'start' | 'stop') => void;
}

export interface RecordingController {
  /** Call with the current path on load and on every route change. */
  update: (pathname: string) => void;
}

export function createRecordingController(deps: RecordingDeps): RecordingController {
  let loaded = false;
  let running = false;
  return {
    update(pathname) {
      if (isStaffPath(pathname)) {
        if (loaded && running) {
          deps.command('stop');
          running = false;
        }
        return;
      }
      if (!loaded) {
        loaded = true;
        running = true;
        deps.inject();
      } else if (!running) {
        running = true;
        deps.command('start');
      }
    },
  };
}

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };

/** The tag's own loader: a call queue, then the script. Same as the snippet that was in index.html. */
export function injectClarity(win: Window & { clarity?: ClarityFn } = window, doc: Document = document): void {
  win.clarity =
    win.clarity ||
    function (...args: unknown[]) {
      (win.clarity!.q = win.clarity!.q || []).push(args);
    };
  const script = doc.createElement('script');
  script.async = true;
  script.src = `https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}`;
  const first = doc.getElementsByTagName('script')[0];
  if (first?.parentNode) first.parentNode.insertBefore(script, first);
  else doc.head.appendChild(script);
}

export function clarityCommand(name: 'start' | 'stop', win: Window & { clarity?: ClarityFn } = window): void {
  try {
    win.clarity?.(name);
  } catch {
    /* recording must never break the page */
  }
}

/** One controller for the page's life. */
export const sessionRecording = createRecordingController({
  inject: () => injectClarity(),
  command: (name) => clarityCommand(name),
});
