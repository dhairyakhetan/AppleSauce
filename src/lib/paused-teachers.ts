import { supabase } from '@/integrations/supabase/client';
import { sharedRead } from '@/lib/shared-read';

/* The slugs of teachers who paused their own listing (Shikshaqmine.is_paused,
   the switch on their dashboard: "Hide your profile from results while your
   batches are full"). A paused teacher stays in teachers_list, so every list of
   teachers has to take these out itself.

   One shared read, kept for five minutes. It REJECTS when the request fails, so
   each caller decides what to do; `loadPausedSlugsOrNone` is the fail-soft form
   for places where showing a paused teacher for a moment beats showing nobody. */
export const loadPausedSlugs = sharedRead<ReadonlySet<string>>(async () => {
  const { data, error } = await supabase
    .from('Shikshaqmine')
    .select('Slug')
    .eq('is_paused', true)
    .returns<{ Slug: string | null }[]>();
  if (error) throw new Error(`paused teachers: ${error.message}`);
  return new Set((data ?? []).map((r) => r.Slug).filter((s): s is string => Boolean(s)));
}, 5 * 60 * 1000);

export async function loadPausedSlugsOrNone(): Promise<ReadonlySet<string>> {
  try {
    return await loadPausedSlugs();
  } catch {
    return new Set();
  }
}

/** Pure: the rows whose teacher is not paused. A row with no slug cannot be paused, so it stays. */
export function withoutPaused<T extends { slug?: string | null }>(rows: readonly T[], paused: ReadonlySet<string>): T[] {
  return paused.size === 0 ? [...rows] : rows.filter((r) => !r.slug || !paused.has(r.slug));
}
