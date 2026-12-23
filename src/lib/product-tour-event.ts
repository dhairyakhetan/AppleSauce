/* The one line a page needs to open the product tour. Kept apart from
   ProductTour.tsx so the header does not bring the tour's own pages and pictures
   into the code every visitor downloads first. */

export const OPEN_TOUR_EVENT = 'shikshaq:open-tour';

export function openProductTour(): void {
  window.dispatchEvent(new CustomEvent(OPEN_TOUR_EVENT));
}
