/**
 * Staff and team screens that must never appear in search results.
 *
 * One list, read by three things: the runtime robots tag (StaffNoIndex), the
 * Disallow lines in public/robots.txt (a test keeps the two in step), and the
 * session-recording switch (session-recording.ts). Add a prefix here when a new staff route is added in App.tsx.
 */
export const STAFF_ROUTE_PREFIXES = [
  '/admin',
  '/checker',
  '/hod',
  '/teacher-review',
  '/games',
] as const;

/** True when the path is one of the prefixes or sits underneath it. */
export function isStaffPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return STAFF_ROUTE_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`));
}
