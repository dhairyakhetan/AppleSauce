import { supabase } from '@/integrations/supabase/client';
import { sharedRead } from '@/lib/shared-read';

/* `papers` is the submit-a-paper table, not the library (that is bank_papers).
   It had no rows at all on 23 Dec 2026, yet search, the library, the results
   page, the school pages and Browse each asked it on every visit, some of them
   waiting for the answer before drawing anything.

   It can fill up again the day a submitted paper is approved, so the read stays,
   but once: one shared list, newest first, kept for five minutes, filtered in
   the browser by whoever needs a slice of it. No `file_url` here: anon may not
   read that column, and naming it fails the whole request. */
export interface SubmittedPaper {
  id: string;
  title: string;
  school: string;
  subject: string;
  class: string;
  board: string;
  exam_type: string;
  year: number;
  created_at: string;
}

const MAX_ROWS = 1000;

/** Published submitted papers, newest first. Rejects when the read fails. */
export const loadSubmittedPapers = sharedRead<SubmittedPaper[]>(async () => {
  const { data, error } = await supabase
    .from('papers')
    .select('id,title,school,subject,class,board,exam_type,year,created_at')
    .eq('is_published', true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(MAX_ROWS)
    .returns<SubmittedPaper[]>();
  if (error) throw new Error(`submitted papers: ${error.message}`);
  return data ?? [];
}, 5 * 60 * 1000);

/** The same list for screens whose main content is the library: a failure here must not take the library down. */
export async function loadSubmittedPapersOrNone(): Promise<SubmittedPaper[]> {
  try {
    return await loadSubmittedPapers();
  } catch {
    return [];
  }
}
