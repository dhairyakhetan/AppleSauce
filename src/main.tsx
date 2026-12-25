import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { claimStaleChunkReload } from "@/components/ErrorBoundary";
import { firstPageReady } from "@/lib/first-page";
import { holdForPrerender, PRERENDER_ID } from "@/lib/prerender-handoff";

/* Vite's own signal that a dynamic import (a lazy route's chunk) failed to
   load, fired on `window` BEFORE the same failure reaches React as a thrown
   render error. Handling it here, ahead of ErrorBoundary, is what actually
   prevents "Something went wrong" from ever painting on a stale-chunk
   navigation: reloading from this listener races the browser to the fix
   before React commits the error UI at all. ErrorBoundary's own recovering
   state (see its componentDidCatch) is the fallback for whatever this misses
   -- a non-Vite import failure, or a browser that does not dispatch this
   event -- so the fix holds even if this listener never fires.
   claimStaleChunkReload is shared with ErrorBoundary so both draw on the same
   one-reload-per-minute budget rather than each getting their own. */
window.addEventListener("vite:preloadError", () => {
  if (claimStaleChunkReload()) window.location.reload();
});

/* scripts/prerender.ts writes a crawlable copy of each route's content into a
   #prerender div beside #root, so the ~1,857 indexable URLs have real HTML
   before any JavaScript runs. It stays on screen, with #root held out of sight,
   until the app has drawn its header for the first time (AppReady in App.tsx),
   so there is no blank page in between; then it is removed and #root shows in
   the same frame, so the two are never on screen together. A timer lets go if the
   app never draws. Absent on a dev server and on any route that was not
   prerendered; holdForPrerender then does nothing. See lib/prerender-handoff.ts. */
const rootElement = document.getElementById("root")!;
const draw = () => {
  holdForPrerender(rootElement);
  createRoot(rootElement).render(<App />);
};
// No ready-made page on screen (a staff page, a dev server): draw at once, there is nothing to keep showing.
if (document.getElementById(PRERENDER_ID)) void firstPageReady(window.location.pathname).then(draw, draw);
else draw();
