import { supabase } from '@/integrations/supabase/client';
import { sharedRead } from '@/lib/shared-read';

/* The site-wide number of approved student reviews, for the trust strip.

   One shared read kept for five minutes, so opening Browse again does not ask
   again. Read from the public view of the reviews, never the base table.
   Rejects when the read fails; the caller then draws no reviews line at all
   rather than a zero. */
export const loadApprovedReviewCount = sharedRead<number>(async () => {
  const { count, error } = await supabase
    .from('teacher_comments_public')
    .select('id', { count: 'exact', head: true })
    .eq('approved', true);
  if (error) throw new Error(`review count: ${error.message}`);
  if (count == null) throw new Error('review count: no count returned');
  return count;
}, 5 * 60 * 1000);
