import type { PaperCardPaper } from '@/components/PaperCard';
import type { BankPaper } from '@/lib/question-bank';
import { paperSourceName } from '@/lib/school-display';

export interface ReadPaper {
  read_at: string;
  paper: PaperCardPaper;
}

/** Pure: the card shape for one library paper. */
export function bankPaperToCard(p: BankPaper): PaperCardPaper {
  // Same test as hasYear() in question-bank.ts, kept local so this file loads without the database client.
  const year = p.year && !p.year.startsWith('year-unknown') ? Number(p.year) : 0;
  return {
    id: p.id,
    title: `Class ${p.cls} ${p.subject}`,
    school: paperSourceName(p.school) ?? '',
    subject: p.subject,
    class: p.cls,
    board: p.board,
    exam_type: p.exam,
    year: Number.isFinite(year) ? year : 0,
    file_url: null,
  };
}

/** Pure: joins what the reader opened (newest first) with the listed papers. A paper that is no
 *  longer listed is left out; a paper opened twice is one card. */
export function readPapersForCards(
  recent: { paperId: string; readAt: string }[],
  index: BankPaper[],
  limit = 40,
): ReadPaper[] {
  const byId = new Map(index.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const out: ReadPaper[] = [];
  for (const r of recent) {
    if (seen.has(r.paperId)) continue;
    const p = byId.get(r.paperId);
    if (!p) continue;
    seen.add(r.paperId);
    out.push({ read_at: r.readAt, paper: bankPaperToCard(p) });
    if (out.length >= limit) break;
  }
  return out;
}
