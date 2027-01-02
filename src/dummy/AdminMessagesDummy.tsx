import { useState } from 'react';
import { AdminMessagesPage } from '@/pages/admin/messages';
import { createFakeContactMessagesApi } from '@/dummy/contact-messages-fake-api';
import { DummyBanner } from '@/dummy/DummyBanner';

/* The Messages section in dummy mode: the real page against an in-memory fake. Test builds only. */
export default function AdminMessagesDummy() {
  const [api] = useState(createFakeContactMessagesApi);
  return <AdminMessagesPage api={api} dummy banner={<DummyBanner leaveTo="/admin?tab=system&section=messages&dummy=0" />} />;
}
