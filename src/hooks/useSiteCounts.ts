import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/integrations/supabase/client';
import { fetchBankSchoolValues } from '@/lib/question-bank';
import { fetchListedTeacherCount } from '@/lib/listed-teachers';
import { readablePapersCountQuery } from '@/lib/readable-papers';

/**
 * The three figures the site describes itself with: listed teachers (not
 * paused), readable papers (listed and not Coming soon:
 * lib/readable-papers.ts), and the number of schools those papers came from.
 *
 * There are four hand-rolled copies of this query in the codebase already
 * (Navbar, ProductTour, About, papers-live-announcement), each with its own
 * caching, its own error handling and its own idea of which table to count.
 * This is the canonical one. New callers use it; the existing four can be
 * retired onto it one at a time.
 *
 * A count that does not arrive stays `null` and its caller draws nothing,
 * rather than rendering a zero or a plausible-looking figure. That is the
 * site's standing rule for numbers and the reason this returns nulls instead
 * of defaulting to 0.
 */
export interface SiteCounts {
  teachers: number | null;
  papers: number | null;
  schools: number | null;
}

const NO_COUNTS: SiteCounts = { teachers: null, papers: null, schools: null };

/** Pure: the three figures out of what site_counts() returned. A figure that is
 *  missing or zero stays null, so nothing is drawn rather than a made-up 0. */
export function parseSiteCountsRow(data: unknown): SiteCounts {
  const row = (Array.isArray(data) ? data[0] : data) as
    | { teachers?: unknown; papers?: unknown; schools?: unknown }
    | null
    | undefined;
  if (!row || typeof row !== 'object') return NO_COUNTS;
  return {
    teachers: Number(row.teachers) || null,
    papers: Number(row.papers) || null,
    schools: Number(row.schools) || null,
  };
}

/** Only a function that is not there at all may send us down the slow path. */
export function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error) && (error?.code === 'PGRST202' || /does not exist/i.test(error?.message ?? ''));
}

/* One call answers all three figures: site_counts() counts listed teachers (a
   paused listing is left out), readable papers and schools with a readable
   paper. Any other failure, a timeout included, gives three nulls: the caller
   draws nothing, and the heavy path below is not run on a bad day, when the
   database is slowest.

   The fallback below runs only where the function does not exist yet (an older
   database): it counts teachers, papers and schools the long way. */
async function loadSiteCounts(): Promise<SiteCounts> {
  let result: { data: unknown; error: { code?: string; message?: string } | null };
  try {
    result = await supabase.rpc('site_counts' as never);
  } catch {
    return NO_COUNTS;
  }
  if (!result.error) return parseSiteCountsRow(result.data);
  if (!isMissingFunction(result.error)) return NO_COUNTS;

  const [teachers, papers, schools] = await Promise.all([
    fetchListedTeacherCount(),
    /* Readable papers only (owner, 12 October 2026): the same rule
       site_counts() applies, written once in lib/readable-papers.ts. */
    readablePapersCountQuery(supabase),
    /* has_school = true: a board-level row carries a board name, not a school,
       in the `school` column, and counting it as a school is what made this
       figure indefensible. */
    fetchBankSchoolValues(true, true),
  ]);
  return {
    teachers,
    papers: papers.count ?? null,
    schools: new Set(schools.filter(Boolean)).size || null,
  };
}

export function useSiteCounts() {
  return useQuery<SiteCounts>({
    queryKey: ['site', 'counts'],
    /* These move a handful of times a week at most, and every surface that
       shows them is chrome rather than the page's subject. */
    staleTime: 5 * 60 * 1000,
    queryFn: loadSiteCounts,
  });
}
