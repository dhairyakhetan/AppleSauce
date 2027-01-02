/* Words a question's text carries that were never on the printed paper: the
   scanner's own "a picture goes here" note, and the bars of the printed table
   some papers set their questions in ("| 17 | Evaluate ... | 1 |").

   Display only. The stored text is never changed (see CLAUDE.md, "Question-paper
   text is never altered"); these functions decide what is drawn on the page. Each
   rule takes only an exact shape seen in the live bank on 1 Jan 2027 and gives
   everything else back character for character. */

export interface QuestionDisplay {
  /** The question shows its picture under the words. Without one the note stays, so a missing picture is still noticed. */
  hasPicture: boolean;
  /** The number printed in the margin. */
  number: string | null | undefined;
  /** The label drawn in the margin when it says more than the number: "14a". */
  shown?: string | null;
  /** The question's marks, drawn on the right of the page. */
  marks: number | null | undefined;
}

export const SEE_PICTURE = '(see picture)';

/* "[figure]", "[diagram]", "[figure not captured: ...]", "![img-0.jpeg](img-0.jpeg)".
   Not "[Fig. 3]" or "[figure 2]": a paper may print those. */
const NOTE = String.raw`(?:!\[img-\d+\.jpe?g\]\(img-\d+\.jpe?g\)|\[(?:figure|diagram)(?: not (?:captured|readable)[^\]\n]*)?\])`;
const NOTES_RUN = new RegExp(String.raw`[ \t]*${NOTE}(?:[ \t]*${NOTE})*[ \t]*`, 'gi');
const HAS_NOTE = new RegExp(NOTE, 'i');

function withoutNotes(text: string): string {
  if (!HAS_NOTE.test(text)) return text;
  return text
    .replace(NOTES_RUN, (run: string, at: number) => {
      const before = text.slice(0, at);
      const after = text.slice(at + run.length);
      // Alone on its line, or the last thing on it: the picture below says it.
      if (after === '' || after.startsWith('\n')) return '';
      if (before === '' || before.endsWith('\n')) return '';
      return ` ${SEE_PICTURE}${/^[,.;:?!)]/.test(after) ? '' : ' '}`;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const core = (s: string) => s.replace(/[*().\s]/g, '').toLowerCase();
const LEAD = /^\s*\|\s*(\*{0,2}\(?\w{0,4}\)?\.?\)?\*{0,2})\s*\|[ \t]*/;
const SEPARATOR_ROW = /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/;
/* " | 1 |", " | | | 2 |", " |" at the very end. The space before the bar keeps "|A|" safe. */
const TAIL = /\s+\|(?:\s*\|)*(?:\s*(\d{1,2}(?:\.\d+)?)\s*\|)?\s*$/;

/** Cuts the closing bars, and the cell in them only when it holds this question's marks, which the page draws
 *  beside it. Any other number belongs to a printed table ("... | 50 |") and stays. */
function withoutTail(text: string, marks: number | null | undefined): string {
  const m = text.match(TAIL);
  if (!m || (m[1] !== undefined && (marks == null || Number(m[1]) !== Number(marks)))) return text;
  return text.slice(0, m.index);
}

/** The opening "| 17 |" of a question that was printed inside a table, or null. */
function tableLead(body: string, { number, shown }: QuestionDisplay): string | null {
  const m = body.match(LEAD);
  if (!m) return null;
  const printed = core(m[1]);
  const label = core(shown ?? '');
  const partLetter = /^[a-z]$/.test(printed) && label.length > 1 && label.endsWith(printed);
  if (printed !== '' && printed !== core(number ?? '') && printed !== label && !partLetter) return null;
  // A real table: its second line is the "| --- |" row.
  if (SEPARATOR_ROW.test(body.split('\n')[1] ?? '')) return null;
  return m[0];
}

function withoutTableBars(body: string, show: QuestionDisplay): string {
  const lead = tableLead(body, show);
  // No opening bar: only a lone "| 2 |" after words that hold no other bar (a formula's own do not count), never the
  // last row of a table.
  if (lead === null) {
    const words = body.replace(/\$\$[^$]*\$\$|\$[^$\n]*\$|\\\(.*?\\\)/g, 'x');
    return /(?:^|\n)[^|\n]*[^|\s][ \t]+\|[ \t]*\d[\d.]*[ \t]*\|\s*$/.test(words) ? withoutTail(body, show.marks) : body;
  }
  const rest = body.slice(lead.length);
  const lastLine = rest.slice(rest.trimEnd().lastIndexOf('\n') + 1);
  const words = rest.includes('\n') && lastLine.trimStart().startsWith('|') ? rest : withoutTail(rest, show.marks);
  return words.trim() === '' ? body : words;
}

/** The heading over the printed choices, left at the end of the words. */
const CHOICES_HEADING = /(\S)\s*\n\s*Answers? ?Options?\s*$/;

/** The words to draw for a question. */
export function displayQuestionText(body: string, show: QuestionDisplay): string {
  const text = withoutTableBars(body, show).replace(CHOICES_HEADING, '$1');
  return show.hasPicture ? withoutNotes(text) : text;
}

const ONLY_A_LETTER = /^\(?[A-Da-d]?[.)]?$/;

/** The choices to draw. An empty list means they are all in the picture. */
export function displayOptions(options: string[] | null | undefined, body: string, show: QuestionDisplay): string[] {
  let list = options ?? [];
  if (list.length > 0 && tableLead(body, show) !== null) {
    const last = list.length - 1;
    // One lone bar may be a determinant's ("6 |A |"): a choice loses its bars only when it ends in two or more.
    const cut = /\|[\s\d.]*\|\s*$/.test(list[last]) ? withoutTail(list[last], show.marks) : list[last];
    if (cut !== list[last]) list = [...list.slice(0, last), cut];
  }
  if (!show.hasPicture || !list.some((o) => HAS_NOTE.test(o))) return list;
  const words = list.map((o) => o.replace(new RegExp(NOTE, 'gi'), '').trim());
  if (words.every((w, i) => ONLY_A_LETTER.test(w) && HAS_NOTE.test(list[i]))) return [];
  return words.map((w) => (w === '' ? SEE_PICTURE : w));
}
