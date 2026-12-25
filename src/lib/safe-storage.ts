/* A place to keep the sign-in that always works.

   With "block all cookies" (or a locked-down school browser) even reading `window.localStorage` throws. The database
   client asked for it while the app was still loading, so nothing started: prerendered pages stayed as plain text with
   no working buttons, every other address stayed white. This hands back the real storage when it can be used, and a
   list held in memory when it cannot: the site works, and a sign-in lasts until the tab is closed. */

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function memoryStore(): KeyStore {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, String(value)),
    removeItem: (key) => void kept.delete(key),
  };
}

/** `read` is a function because the reading itself is what throws. */
export function usableStore(read: () => KeyStore | null | undefined): KeyStore {
  try {
    const store = read();
    if (!store) return memoryStore();
    store.getItem('shikshaq_storage_check');
    return store;
  } catch {
    return memoryStore();
  }
}
