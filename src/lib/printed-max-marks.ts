import { supabase } from '@/integrations/supabase/client';

/* The maximum marks PRINTED on the paper ("Maximum Marks: 80"), read from its
   scan and stored in bank_papers.printed_max_marks beside `marks`, which is the
   sum of every question and is often higher, because a paper that says "answer
   any four of seven" prints all seven (Vishal's pick 12, 2 January 2027).

   Read on its own rather than in PAPER_COLUMNS: a named column the database
   does not have yet fails the whole request, and that list feeds every papers
   page. Here the worst case is that the page shows the sum, as it always did. */

/** The printed maximum, or null when none was read from the paper. Never throws. */
export async function readPrintedMax(paperId: string): Promise<number | null> {
  try {
    const { data, error } = await supabase
      .from('bank_papers')
      .select('printed_max_marks' as 'marks')
      .eq('id', paperId)
      .maybeSingle();
    if (error || !data) return null;
    return asMax((data as unknown as { printed_max_marks?: unknown }).printed_max_marks);
  } catch {
    return null;
  }
}

/** A usable maximum: a whole number above zero. */
export function asMax(value: unknown): number | null {
  const n = value === null || value === undefined || value === '' ? NaN : Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** What to say about a paper's marks. `printed` is undefined while it is still being read: then nothing is said, so the
 *  page never shows the sum for a moment and then a different number. */
export function marksFact(printed: number | null | undefined, sum: number): { label: string; value: number } | null {
  if (printed === undefined) return null;
  if (printed) return { label: 'Maximum marks', value: printed };
  return sum > 0 ? { label: 'Marks across all questions', value: sum } : null;
}
