import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/* Shown on the sign-in page when the page was opened inside another app's
   built-in browser (Instagram, Facebook, an Android WebView). Google turns
   sign-in away there, so the note says so and how to get out, and offers the
   link to copy. It sits above the buttons; the Google button stays on the page
   in case the guess about the browser was wrong. */

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older built-in browsers have no clipboard API: fall back to selecting text in a hidden box.
    try {
      const box = document.createElement('textarea');
      box.value = text;
      box.setAttribute('readonly', '');
      box.style.position = 'fixed';
      box.style.opacity = '0';
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(box);
      return ok;
    } catch {
      return false;
    }
  }
}

export function InAppBrowserNote() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copyLink = async () => {
    const ok = await copyText(window.location.href);
    setState(ok ? 'copied' : 'failed');
    window.setTimeout(() => setState('idle'), 3000);
  };

  return (
    <div
      role="note"
      data-testid="in-app-browser-note"
      className="rounded-[18px] bg-white/[0.08] px-4 py-3 text-[14px] leading-[1.5] text-background/80"
    >
      <p className="font-semibold text-background">Google sign-in needs your normal browser</p>
      <p className="mt-1">
        This page is open inside another app, and Google does not let you sign in from there. Sign in with your email
        below, or tap the menu at the top and choose Open in browser, then sign in with Google.
      </p>
      <button
        type="button"
        onClick={copyLink}
        className="shikshaq-tap mt-1 inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-indigo-link-on-dark"
      >
        {state === 'copied' ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {state === 'copied' ? 'Link copied' : state === 'failed' ? 'Could not copy, press and hold the address instead' : 'Copy link'}
      </button>
    </div>
  );
}
