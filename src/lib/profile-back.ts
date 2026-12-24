/* Where "Back to results" goes from a teacher's page.

   A card on a list of teachers (Browse, a subject page, an area page) passes the list's own
   path and search in the link state, so the page behind a profile can be
   found again with the search and filters intact. When the visitor came from
   such a list, going back through the browser's own history also keeps the
   scroll position. */

export interface ProfileLinkState {
  fromBrowse?: string;
}

/** The link state a card on `pathname` gives the profile it links to, or undefined off a teacher list. */
export function profileLinkState(pathname: string, search: string): ProfileLinkState | undefined {
  const isTeacherList = pathname === '/browse' || /-tuition-teachers-in-[a-z0-9-]+\/?$/.test(pathname);
  return isTeacherList ? { fromBrowse: `${pathname}${search}` } : undefined;
}

/** A remembered list path is only trusted when it is a path on this site. */
function safeListPath(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : null;
}

export type BackTarget = { kind: 'history' } | { kind: 'path'; to: string };

/** `historyIndex` is window.history.state.idx: above 0 means there is an earlier page of ours to go back to. */
export function backTarget(state: unknown, historyIndex: number | undefined, browsePath: string): BackTarget {
  const fromList = safeListPath((state as ProfileLinkState | null | undefined)?.fromBrowse);
  if (fromList && typeof historyIndex === 'number' && historyIndex > 0) return { kind: 'history' };
  return { kind: 'path', to: fromList ?? browsePath };
}
