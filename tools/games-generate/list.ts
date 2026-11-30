import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chapterId, checkBoard, checkSubject } from '../../src/lib/games/details';
import type { ListChapter } from '../../src/lib/games/rows';

const here = dirname(fileURLToPath(import.meta.url));

/** The site's list of chapters, from the sample file (the same list the dummy mode uses; the live one is in the database). */
export function loadList(): ListChapter[] {
  const raw = JSON.parse(readFileSync(join(here, '../../src/dummy/games-sample-chapters.json'), 'utf8')) as {
    groups: { board: string; class: number; subject: string; chapters: [number, string][] }[];
  };
  return raw.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => {
    const id = chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? `${g.board}${g.class}${no}`;
    return { chapter_id: id, board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true };
  }));
}
