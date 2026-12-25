/* Cleaning stored HTML before it is drawn.

   DOMPurify is only loaded when some text actually has markup to clean. Plain
   text (no "<" and no "&") is turned into safe HTML here by construction: with no
   "<" there is no tag to begin with, so the only things written are the
   escaped ">" and the line breaks. Until the library has arrived, markup text is
   not drawn at all, never drawn unclean. */

export type Purify = { sanitize: (dirty: string, config?: Record<string, unknown>) => string };

export function hasMarkupChars(content: string): boolean {
  return /[<&]/.test(content);
}

/** Plain text (no "<" and no "&") as HTML: ">" escaped, new lines as <br />. */
export function plainTextHtml(content: string): string {
  return content.replace(/>/g, '&gt;').replace(/\n/g, '<br />');
}

/** The same cleaning rules the footer has always used, with the library given in. */
export function sanitizeWith(purify: Purify, content: string): string {
  if (/<[a-z][\s\S]*>/i.test(content)) {
    return purify.sanitize(content, {
      ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      ALLOWED_ATTR: ['href', 'target', 'rel'],
    });
  }
  return purify.sanitize(content.replace(/\n/g, '<br />'), { ALLOWED_TAGS: ['br'] });
}

let loaded: Purify | null = null;
let loading: Promise<Purify> | null = null;

/** The library if it has already arrived. */
export function loadedPurify(): Purify | null {
  return loaded;
}

/** Loads DOMPurify once; a failed load is forgotten so the next call tries again. */
export function loadPurify(): Promise<Purify> {
  if (!loading) {
    loading = import('dompurify').then(
      (m) => (loaded = m.default as unknown as Purify),
      (err: unknown) => {
        loading = null;
        throw err;
      },
    );
  }
  return loading;
}
