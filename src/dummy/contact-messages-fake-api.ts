import { CONTACT_PAGE, type ContactMessageRow, type ContactMessagesApi } from '@/lib/contact-messages-api';

/** In-memory fake of the contact messages for dummy mode. Every person and number is made up. Nothing touches Supabase. */
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

const START: ContactMessageRow[] = [
  { id: 'm1', created_at: ago(1), reason: 'teacher', name: 'Priya Sharma', contact: '98300 00001', message: 'Looking for a Class 10 ICSE Maths teacher near Ballygunge. My son is free after 6 on weekdays.', done_at: null, done_by_name: null },
  { id: 'm2', created_at: ago(20), reason: 'wrong', name: 'Arjun Dey', contact: 'arjun@example.com', message: 'The 2024 Physics paper has two questions numbered 4.\nThe second should be 5.', done_at: null, done_by_name: null },
  { id: 'm3', created_at: ago(70), reason: 'list', name: 'Rina Sen', contact: '+91 98300 00003', message: 'I applied last week. How long does it take?', done_at: ago(60), done_by_name: 'Dummy Admin' },
];

export function createFakeContactMessagesApi(): ContactMessagesApi {
  let rows = START.map((r) => ({ ...r }));
  return {
    async list(waiting, offset) {
      await new Promise((r) => setTimeout(r, 120));
      const all = rows.filter((r) => (r.done_at === null) === waiting);
      return { total: all.length, rows: all.slice(offset, offset + CONTACT_PAGE) };
    },
    async setDone(id, done) {
      rows = rows.map((r) => (r.id === id ? { ...r, done_at: done ? new Date().toISOString() : null, done_by_name: done ? 'Dummy Admin' : null } : r));
    },
  };
}
