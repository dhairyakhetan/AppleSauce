/* The contact form only opens the visitor's email app; it has no inbox of its
   own. So the message is never lost: it stays on the page, is kept in this tab
   (sessionStorage), and can be copied as plain text if no email app opened. */

export const CONTACT_EMAIL = 'ngo.aquaterra@gmail.com';
export const CONTACT_DRAFT_KEY = 'shikshaq_contact_draft';

export interface ContactDraft {
  reason: string;
  name: string;
  contact: string;
  message: string;
}

/** Pure: the mailto link for a message. */
export function composeMailto(reasonLabel: string, d: Pick<ContactDraft, 'name' | 'contact' | 'message'>): string {
  const subject = encodeURIComponent(`Shikshaq - ${reasonLabel}`);
  const body = encodeURIComponent(`Name: ${d.name}\nReach me on: ${d.contact}\n\n${d.message}`);
  return `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
}

/** Pure: the whole message as plain text, ready to paste into any email or chat. */
export function composePlainMessage(reasonLabel: string, d: Pick<ContactDraft, 'name' | 'contact' | 'message'>): string {
  return `To: ${CONTACT_EMAIL}\nSubject: Shikshaq - ${reasonLabel}\n\nName: ${d.name}\nReach me on: ${d.contact}\n\n${d.message}`;
}

/** Pure: the saved text back as a draft, or null when it is not one or holds nothing typed. */
export function parseContactDraft(raw: string | null): ContactDraft | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown> | null;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
    const d: ContactDraft = {
      reason: str(p.reason, 40),
      name: str(p.name, 200),
      contact: str(p.contact, 200),
      message: str(p.message, 5000),
    };
    return d.name.trim() || d.contact.trim() || d.message.trim() ? d : null;
  } catch {
    return null;
  }
}

export function readContactDraft(): ContactDraft | null {
  try {
    return parseContactDraft(sessionStorage.getItem(CONTACT_DRAFT_KEY));
  } catch {
    return null;
  }
}

export function saveContactDraft(d: ContactDraft): void {
  try {
    if (!d.name.trim() && !d.contact.trim() && !d.message.trim()) sessionStorage.removeItem(CONTACT_DRAFT_KEY);
    else sessionStorage.setItem(CONTACT_DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable: the form still works, it just cannot be restored */
  }
}

export function clearContactDraft(): void {
  try {
    sessionStorage.removeItem(CONTACT_DRAFT_KEY);
  } catch {
    /* nothing to clear */
  }
}
