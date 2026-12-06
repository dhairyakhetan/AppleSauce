/*
 * The files this person has sent from this browser: for each file name, the code of the text that was sent
 * (`fingerprint` in subject-files.ts). Dropping the same file again, unchanged, is then turned away at once, before
 * anything waits on the database: sent questions only join the site's list once an HoD approves them, so the site's
 * own list can't say yet. A file that was changed (fixed) has a different code and is taken again. Names are subject
 * codes, so this stays small. Kept in the browser only; a private window keeps it until the page closes.
 */
const KEY = 'games.sentFiles';

type Sent = Record<string, string>;

function read(): Sent {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Sent) : {};
  } catch { return {}; }
}

/** The files sent so far: name to the code of the text. */
export const readSentFiles = (): Sent => read();

/** Remembers these files as sent. */
export function rememberSentFiles(files: { name: string; code: string }[]) {
  const all = read();
  for (const f of files) all[f.name] = f.code;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private window */ }
}
