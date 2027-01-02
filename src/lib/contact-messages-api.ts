import { supabase } from '@/integrations/supabase/client';
import { looksLikeEmail } from '@/lib/email-shape';

/* The messages sent from /contact (2 Jan 2027): the form sends one, and admins read them on Admin, System, Messages.
   Everything goes through the functions in 20270102100000_contact_messages.sql; nobody reads the table itself. */

export type ContactReason = 'teacher' | 'paper' | 'list' | 'wrong';

export const CONTACT_REASON_LABEL: Record<ContactReason, string> = {
  teacher: 'Finding a teacher',
  paper: 'A paper',
  list: 'I teach, list me',
  wrong: 'Something is wrong',
};

export interface NewContactMessage {
  reason: ContactReason;
  name: string;
  contact: string;
  message: string;
}

export interface ContactMessageRow extends NewContactMessage {
  id: string;
  created_at: string;
  done_at: string | null;
  done_by_name: string | null;
}

/** Something we can reply to: an email, or a number with at least ten digits. Same rule as the database. */
export function contactProblem(value: string): string | undefined {
  const v = value.trim();
  if (!v) return 'A WhatsApp number or email so we can reply';
  if (looksLikeEmail(v)) return undefined;
  const digits = v.replace(/\D/g, '').length;
  return !v.includes('@') && digits >= 10 && digits <= 15 ? undefined : 'Check this: a 10-digit WhatsApp number, or an email';
}

/** "on WhatsApp" for a number, "by email" for an address. */
export const replyBy = (contact: string): string => (contact.includes('@') ? 'by email' : 'on WhatsApp');

export type SendResult = { ok: true } | { ok: false; why: string | null };

/** Sends one message. `ok` only when the database says it has it. `why` is a sentence for the person when it gave a reason. */
export async function sendContactMessage(m: NewContactMessage): Promise<SendResult> {
  try {
    const { data, error } = await supabase.rpc('contact_submit' as never, {
      p_reason: m.reason,
      p_name: m.name.trim(),
      p_contact: m.contact.trim(),
      p_message: m.message.trim(),
    } as never);
    if (!error && (data as unknown) === true) return { ok: true };
    return { ok: false, why: error && (error.code === '22023' || error.code === '54000') ? error.message : null };
  } catch {
    return { ok: false, why: null };
  }
}

export const CONTACT_PAGE = 50;

export interface ContactMessagesApi {
  list(waiting: boolean, offset: number): Promise<{ total: number; rows: ContactMessageRow[] }>;
  setDone(id: string, done: boolean): Promise<void>;
}

export const realContactMessagesApi: ContactMessagesApi = {
  async list(waiting, offset) {
    const { data, error } = await supabase.rpc('admin_contact_messages' as never, { p_waiting: waiting, p_offset: offset, p_limit: CONTACT_PAGE } as never);
    if (error) throw error;
    return data as unknown as { total: number; rows: ContactMessageRow[] };
  },
  async setDone(id, done) {
    const { error } = await supabase.rpc('admin_contact_done' as never, { p_id: id, p_done: done } as never);
    if (error) throw error;
  },
};

/** Where a tap on the sender's number or email goes: a WhatsApp chat or a new email. */
export function replyHref(row: Pick<ContactMessageRow, 'contact' | 'name'>): string {
  if (row.contact.includes('@')) return `mailto:${row.contact}?subject=${encodeURIComponent('Your message to Shikshaq')}`;
  const digits = row.contact.replace(/\D/g, '').replace(/^0+/, '');
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}
