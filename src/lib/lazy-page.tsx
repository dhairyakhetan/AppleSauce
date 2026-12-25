import { lazy, useState, type ComponentType } from 'react';

/* A page loaded on its own, that draws at once when its code is already here.

   React.lazy always suspends the first time it is drawn, even when the file arrived long ago (a link the pointer
   rested on, or the page named in the prerendered <head>). The reader then got the loading skeleton, or an empty
   frame, before a page that was ready. Here the loaded page is remembered, and drawn directly the next time. */

type Module = { default: ComponentType };
export type LazyPage = ComponentType & { preload: () => Promise<unknown> };

const pages = new Map<string, LazyPage>();

export function lazyPage(name: string, load: () => Promise<Module>): LazyPage {
  let ready: ComponentType | null = null;
  let pending: Promise<Module> | null = null;
  const preload = () => {
    pending ??= load().then(
      (m) => {
        ready = m.default;
        return m;
      },
      (err) => {
        pending = null; // a dropped connection must not be remembered: the next try asks again
        throw err;
      },
    );
    return pending;
  };
  const Later = lazy(preload);
  function Page() {
    // Chosen once: swapping Later for the page itself while it is on screen would start the page over.
    const [Chosen] = useState<ComponentType>(() => ready ?? Later);
    return <Chosen />;
  }
  const page: LazyPage = Object.assign(Page, { preload });
  pages.set(name, page);
  return page;
}

/** Fetches a page's code ahead of time. Unknown names are ignored. */
export function preloadPage(name: string): Promise<unknown> {
  return pages.get(name)?.preload() ?? Promise.resolve();
}
