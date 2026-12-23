/* Words a person has typed on Approve questions (an Edit box or a reason for rejecting) that would be lost when their batch goes
   back to the pool: after five quiet minutes, after the hold lapsed, or when the database refuses the change for that reason. */

/** What an open Edit box holds: its question, the words it started with and the words now. */
export type EditDraft = { id: string; start: string; text: string };

/** Words to keep on screen: `edit` is an Edit box, `reason` the reason for a rejection. */
export type Unsaved = { kind: 'edit' | 'reason'; text: string };

/** The database says the person no longer holds the batch (what Edit and Approve get when the hold has lapsed). */
export const holdLost = (message: string): boolean => /batch you were given/i.test(message);

/** The window events that count as the person being there. Typing counts, including a phone keyboard that only fires `input`. */
export const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'input', 'compositionupdate', 'scroll', 'wheel', 'touchstart'] as const;

/**
 * The typed words that a batch going back has taken off the screen, or null when nothing typed is lost.
 * `onPage`: the ids of the questions still on the page. A question given back leaves it; one that was decided stays.
 * An Edit box counts only if its words differ from where it started.
 */
export function unsavedWords(open: {
  editing: string | null;
  draft: EditDraft | null;
  why: { ids: string[] } | null;
  reason: string;
}, onPage: ReadonlySet<string>): Unsaved | null {
  const { editing, draft, why, reason } = open;
  if (editing && !onPage.has(editing) && draft && draft.id === editing && draft.text.trim() !== draft.start.trim()) {
    return { kind: 'edit', text: draft.text };
  }
  if (why && why.ids.length > 0 && why.ids.every((id) => !onPage.has(id)) && reason.trim()) {
    return { kind: 'reason', text: reason };
  }
  return null;
}

/** The plain message beside the kept words. */
export function unsavedMessage(u: Unsaved): string {
  const what = u.kind === 'edit' ? 'your changes to the question' : 'your reason for rejecting';
  return `Your batch went back before ${what} could be saved, so nothing was changed. Your words are kept below: copy them first. `
    + 'Then press Get questions. If this question comes to you again, open Edit (or Reject) and paste them in.';
}
