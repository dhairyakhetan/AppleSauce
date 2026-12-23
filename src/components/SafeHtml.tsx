import { useEffect, useMemo, useState } from 'react';
import { hasMarkupChars, loadPurify, loadedPurify, plainTextHtml, sanitizeWith } from '@/lib/safe-html';

/** Stored text drawn as cleaned HTML. Text with markup waits (draws nothing) until the cleaner has loaded. */
export function SafeHtml({ html, className }: { html: string; className?: string }) {
  const plain = !hasMarkupChars(html);
  const [purify, setPurify] = useState(loadedPurify);

  useEffect(() => {
    if (plain || purify) return;
    let live = true;
    loadPurify().then(
      (p) => { if (live) setPurify(() => p); },
      () => {},
    );
    return () => { live = false; };
  }, [plain, purify]);

  const clean = useMemo(
    () => (plain ? plainTextHtml(html) : purify ? sanitizeWith(purify, html) : null),
    [plain, purify, html],
  );
  if (clean === null) return null;
  return <div className={className} dangerouslySetInnerHTML={{ __html: clean }} />;
}
