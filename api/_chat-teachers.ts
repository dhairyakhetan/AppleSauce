// Turns a chat message into a teacher lookup. Kept free of any database code so
// it can be tested on its own. The leading underscore keeps Vercel from serving
// this file as an endpoint.

/** What people type, and the name the site's own subject list uses. Longer names first, so "computer science" is not read as "science". */
const SUBJECT_WORDS: [RegExp, string][] = [
  [/\benvironmental (science|studies)\b|\bevs\b/, 'Environmental Science'],
  [/\bpolitical science\b/, 'Political Science'],
  [/\bhome science\b/, 'Home Science'],
  [/\b(computer|computers|computer science|computer applications|coding|python|java)\b/, 'Computers'],
  [/\bsocial (studies|science)\b/, 'Social Studies'],
  [/\bbusiness studies\b/, 'Business Studies'],
  [/\blegal studies\b/, 'Legal Studies'],
  [/\b(maths?|mathematics|statistics)\b/, 'Maths'],
  [/\bphysics\b/, 'Physics'],
  [/\bchemistry\b/, 'Chemistry'],
  [/\bbiology\b/, 'Biology'],
  [/\bscience\b/, 'Science'],
  [/\benglish\b/, 'English'],
  [/\bhindi\b/, 'Hindi'],
  [/\bbengali\b/, 'Bengali'],
  [/\bsanskrit\b/, 'Sanskrit'],
  [/\b(history|civics)\b/, 'History & Civics'],
  [/\bgeography\b/, 'Geography'],
  [/\beconomics\b/, 'Economics'],
  [/\b(accounts|accountancy|accounting)\b/, 'Accounts'],
  [/\bcommerce\b/, 'Commerce'],
  [/\bpsychology\b/, 'Psychology'],
  [/\bsociology\b/, 'Sociology'],
];

export function chatSubject(message: string): string | null {
  const text = message.toLowerCase();
  return SUBJECT_WORDS.find(([words]) => words.test(text))?.[1] ?? null;
}

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

function chatClass(text: string): string | null {
  const found = /\b(?:class|grade|std)\s*(\d{1,2}|[ivx]+)\b/.exec(text)?.[1];
  if (!found) return null;
  const n = ROMAN.includes(found) ? ROMAN.indexOf(found) + 1 : Number(found);
  return n >= 1 && n <= 12 ? String(n) : null;
}

function chatBoard(text: string): string | null {
  const found = /\b(icse|isc|cbse|igcse|ib)\b/.exec(text)?.[1];
  return found ? found.toUpperCase() : null;
}

export interface ChatListing {
  Slug: string;
  Subjects: string | null;
  Area: string | null;
  'Classes Taught for Backend': string | null;
  'School Boards Catered': string | null;
}

const listOf = (value: string | null) => (value ?? '').split(/[,/]/).map((v) => v.trim()).filter(Boolean);

/** The listings that fit everything the message names: the subject, and the class, board and area if it names one. */
export function matchChatListings<T extends ChatListing>(message: string, subject: string, listings: T[]): T[] {
  const text = message.toLowerCase();
  const cls = chatClass(text);
  const board = chatBoard(text);
  const namesArea = (area: string) => new RegExp(`(^|\\W)${area.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`).test(text);
  // "New Alipore" must not also match every teacher in Alipore: the longest area the message names is the one meant.
  const area = [...new Set(listings.flatMap((l) => listOf(l.Area)))].filter(namesArea).sort((a, b) => b.length - a.length)[0];

  return listings.filter(
    (l) =>
      listOf(l.Subjects).includes(subject) &&
      (!cls || listOf(l['Classes Taught for Backend']).includes(cls)) &&
      (!board || listOf(l['School Boards Catered']).includes(board)) &&
      (!area || listOf(l.Area).includes(area)),
  );
}
