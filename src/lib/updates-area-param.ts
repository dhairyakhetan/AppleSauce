/* The Updates page keeps its chosen area in the address (?area=hod), so a
   reload, a shared link or the back button keep the filter. */

export const UPDATES_AREA_PARAM = 'area';

/** The area named by the address, or 'all' when it is missing or not one the visitor can see. */
export function areaFromParam<A extends string>(param: string | null, areas: readonly A[]): A | 'all' {
  return param && (areas as readonly string[]).includes(param) ? (param as A) : 'all';
}

/** The search string for a chosen area: 'all' leaves no parameter, other parameters are kept. */
export function withAreaParam(current: URLSearchParams, area: string): URLSearchParams {
  const next = new URLSearchParams(current);
  if (area === 'all') next.delete(UPDATES_AREA_PARAM);
  else next.set(UPDATES_AREA_PARAM, area);
  return next;
}
