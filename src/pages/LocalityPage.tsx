import { useRef } from 'react';
import { useLocation, Navigate } from 'react-router-dom';
import Browse from './Browse';
// eslint-disable-next-line react-refresh/only-export-components
export { firstReads } from './Browse';
import { SUBJECT_PATH_TO_FILTER } from '@/utils/subjectMapping';
import { SUBJECT_META } from '@/content/subject-meta';
import { LOCALITY_PAGES } from '@/content/locality-pages.generated';
import { localitySeoTitle } from '@/lib/locality';

/** The address this page really shows: the bare one with its own filter added. Null when that is already there.
 *  lib/first-page.ts asks for it too, before the first draw of a visit. */
// eslint-disable-next-line react-refresh/only-export-components
export function firstAddress(pathname: string, search: string): string | null {
  const entry = LOCALITY_PAGES.find((p) => p.path === pathname);
  const filter = entry ? SUBJECT_PATH_TO_FILTER[entry.subjectPath] : undefined;
  const params = new URLSearchParams(search);
  if (!entry || !filter || params.has('filter_subjects')) return null;
  params.set('filter_subjects', filter);
  params.set('filter_areas', entry.area);
  return `${pathname}?${params.toString()}`;
}

/**
 * /maths-tuition-teachers-in-salt-lake: a subject page narrowed to one area.
 *
 * Only routes listed in LOCALITY_PAGES exist (App.tsx registers exactly those),
 * and that list is generated from real teacher counts, so the title's N is a
 * measured number. The description is generated with the list (it names the
 * real board mix), so the browser and the prerender read the same string.
 *
 * Filters go in the URL the same way SubjectPage does it, so the existing
 * Browse filter machinery (chips, counts, cards) does all the work.
 */
export default function LocalityPage() {
  const location = useLocation();
  const initialisedRef = useRef(false);

  const entry = LOCALITY_PAGES.find((p) => p.path === location.pathname);
  const meta = entry ? SUBJECT_META[entry.subjectPath] : undefined;
  const filterValue = entry ? SUBJECT_PATH_TO_FILTER[entry.subjectPath] : undefined;

  if (!entry || !meta || !filterValue) return <Navigate to="/all-tuition-teachers-in-kolkata" replace />;

  const address = firstAddress(location.pathname, location.search);
  if (address && !initialisedRef.current) {
    initialisedRef.current = true;
    return <Navigate to={address} replace />;
  }
  initialisedRef.current = true;

  const seo = {
    title: localitySeoTitle(meta.label, entry.area, entry.count),
    description: entry.description,
  };

  return (
    <Browse
      manageSeo={false}
      pageContext={{ kind: 'subject', label: meta.label }}
      seo={seo}
      locality={{ area: entry.area, subjectPath: entry.subjectPath }}
    />
  );
}
