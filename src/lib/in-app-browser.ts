/* Google refuses to sign anyone in from inside the small built-in browsers that
   Instagram and Facebook open links in (and from an Android WebView in general).
   The person only sees an error page, so the sign-in screen says so up front.

   Detection is by user agent, which can be wrong either way. That is why the
   screen only adds a note and never takes the Google button away. */

/** Pure: true when the user agent looks like an app's built-in browser. */
export function isInAppBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  // Facebook (FBAN on iPhone, FBAV on both) and Instagram name themselves.
  if (/\bFBAN\b|\bFBAV\b|FB_IAB|\bInstagram\b/i.test(userAgent)) return true;
  // An Android WebView carries "; wv)" in the platform part. Ordinary Chrome,
  // Samsung Internet and Safari never do.
  return /;\s*wv\)/.test(userAgent);
}

/** Reads the current browser's user agent; false where there is none (tests, server). */
export function runningInAppBrowser(): boolean {
  return typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent);
}
