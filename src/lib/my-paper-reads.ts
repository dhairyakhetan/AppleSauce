import { supabase } from '@/integrations/supabase/client';

/* What the signed-in reader has opened lately.

   The account menu, the Account page and the library all counted `paper_reads`,
   a table only the old submitted-paper reader writes to, so every reader was
   told "0 papers" however many they had opened. Real opens of library papers are
   recorded in read_events, which nobody may read directly; my_paper_reads()
   returns the caller's own rows and nothing else.

   `null` means "not known" (signed out, the function is not there yet, or the
   read failed): callers draw nothing, never a zero. */
export interface MyPaperReads {
  /** Different papers opened in the period the site keeps. */
  total: number;
  /** Different papers opened in the last seven days. */
  week: number;
  lastReadAt: string | null;
  /** Newest first, one row per paper. */
  recent: { paperId: string; readAt: string }[];
}

/** Pure: turns the function's answer into the shape above, or null when it is not one. */
export function parseMyPaperReads(raw: unknown): MyPaperReads | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const total = Number(o.total);
  const week = Number(o.week);
  if (!Number.isFinite(total) || !Number.isFinite(week)) return null;
  const recent = (Array.isArray(o.recent) ? o.recent : [])
    .map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return typeof row.paper_id === 'string' && typeof row.read_at === 'string'
        ? { paperId: row.paper_id, readAt: row.read_at }
        : null;
    })
    .filter((r): r is { paperId: string; readAt: string } => r !== null);
  return { total, week, lastReadAt: recent[0]?.readAt ?? null, recent };
}

export async function loadMyPaperReads(): Promise<MyPaperReads | null> {
  const { data, error } = await supabase.rpc('my_paper_reads' as never);
  if (error) return null;
  return parseMyPaperReads(data);
}

/** Shared react-query key, so the menu, Account and the library ask once between them. */
export const myPaperReadsKey = (userId: string | undefined) => ['my-paper-reads', userId ?? null] as const;
