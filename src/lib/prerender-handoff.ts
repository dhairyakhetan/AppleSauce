/* From the crawlable page to the real one.

   scripts/prerender.ts writes a copy of each route's content into a #prerender
   block beside #root, so the page has real HTML before any script runs. The real
   app used to remove that block BEFORE its first render, which left a blank
   screen until React had drawn (0.7 s on a slow phone, 23 Dec 2026).

   Now the block stays on screen and #root is held out of sight (still laid out,
   so anything that measures itself on mount measures correctly, but not painted
   and not read out) until the app's first commit: its header and bottom bar, with
   the route's skeleton if its code is still on the way. Then both changes happen in
   the same frame: the block goes, #root appears. They are never on screen
   together. It does NOT wait for the route itself: that was tried, and kept the
   plain block on screen up to three seconds longer than the header needed.
   If the app never gets drawn (an error), a timer does the same, so the page can
   never stay stuck. How the block looks meanwhile: `#prerender` in index.css. */

export const PRERENDER_ID = 'prerender';
export const HANDOFF_TIMEOUT_MS = 4000;

type Doc = Pick<Document, 'getElementById'>;
interface Held {
  root: HTMLElement;
  saved: Array<[string, string]>;
  timer: ReturnType<typeof setTimeout>;
  doc: Doc;
}

/* The styles that keep #root laid out at the top of the page without pushing
   the prerendered block down (the block follows #root in the document). */
const HOLD_STYLES: Array<[string, string]> = [
  ['position', 'absolute'],
  ['top', '0'],
  ['left', '0'],
  ['right', '0'],
  ['visibility', 'hidden'],
];

let held: Held | null = null;

/** Before the first render. Does nothing when there is no prerendered block (dev server, un-prerendered route). */
export function holdForPrerender(root: HTMLElement, doc: Doc = document, timeoutMs = HANDOFF_TIMEOUT_MS): void {
  if (held || !doc.getElementById(PRERENDER_ID)) return;
  const saved = HOLD_STYLES.map(([prop]): [string, string] => [prop, root.style.getPropertyValue(prop)]);
  for (const [prop, value] of HOLD_STYLES) root.style.setProperty(prop, value);
  held = { root, saved, doc, timer: setTimeout(releasePrerender, timeoutMs) };
}

/** Once the app is drawn (or the timer runs out). Safe to call any number of times. */
export function releasePrerender(): void {
  if (!held) return;
  const { root, saved, timer, doc } = held;
  held = null;
  clearTimeout(timer);
  doc.getElementById(PRERENDER_ID)?.remove();
  for (const [prop, value] of saved) {
    if (value) root.style.setProperty(prop, value);
    else root.style.removeProperty(prop);
  }
}
