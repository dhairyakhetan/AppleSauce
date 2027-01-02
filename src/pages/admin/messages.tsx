import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { useAuth } from '@/lib/auth-context';
import { adminToast, useAdminGuard, AdminGuardErrorState } from '@/components/AdminConsole';
import { AdminHeader, AdminAuditNote, buildAdminNav } from '@/pages/admin/shell';
import { AdminStack } from '@/pages/admin/embed';
import { AdminPageIntroPanel } from '@/components/admin/AdminHelp';
import { AdminPanelHeader } from '@/pages/admin/AdminTable';
import { BentoPanel } from '@/components/layout/PageContainer';
import { AdminEmpty, AdminError, AdminLoading } from '@/components/admin/AdminState';
import { AdminPillButton } from '@/components/admin/AdminPillButton';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useRefreshAdminCounts } from '@/pages/admin/useAdminSectionCounts';
import { CONTACT_PAGE, CONTACT_REASON_LABEL, realContactMessagesApi, replyHref, type ContactMessageRow, type ContactMessagesApi } from '@/lib/contact-messages-api';
import { PREVIEW_TOOLS } from '@/lib/preview-tools';
import { isDummyMode } from '@/lib/dummy-mode';
import { cn } from '@/lib/utils';

const DummyAdminMessages = PREVIEW_TOOLS ? lazy(() => import('@/dummy/AdminMessagesDummy')) : null;

/* Messages sent from the contact page (2 Jan 2027). Two lists: waiting, and dealt with. Tapping the number or the email
   opens the reply; "Dealt with" moves it to the other list and can be taken back. Nothing is deleted here. */

const when = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true });

/** The list, or the reason there is none. Pure, so every state can be checked. */
export function MessagesBody({ rows, settled, error, waiting, busyId, onRetry, onDone }: {
  rows: ContactMessageRow[];
  settled: boolean;
  error: boolean;
  waiting: boolean;
  busyId: string | null;
  onRetry: () => void;
  onDone: (r: ContactMessageRow, done: boolean) => void;
}) {
  if (!settled) return <AdminLoading shape="rows" rows={4} label="Loading the messages" />;
  if (error) return <AdminError what="the messages" onRetry={onRetry} />;
  if (rows.length === 0) {
    return waiting ? (
      <AdminEmpty title="No message is waiting" hint="What people send from the Contact page shows up here." className="rounded-2xl bg-muted" />
    ) : (
      <AdminEmpty title="Nothing dealt with yet" hint="Messages you mark as dealt with move here." className="rounded-2xl bg-muted" />
    );
  }
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id} className="rounded-[18px] bg-muted p-4" data-testid="contact-message">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[15px] font-bold text-foreground">{r.name}</p>
              <p className="mt-0.5 text-[13px] text-warm-secondary">
                {CONTACT_REASON_LABEL[r.reason] ?? 'Message'} · {when(r.created_at)}
              </p>
            </div>
            <a
              href={replyHref(r)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center break-all rounded-full bg-card px-4 text-[14px] font-bold text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {r.contact}
            </a>
          </div>
          <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-[1.55] text-foreground">{r.message}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <AdminPillButton variant={waiting ? 'primary' : 'secondary'} busy={busyId === r.id} disabled={busyId !== null} onClick={() => onDone(r, waiting)}>
              {waiting ? 'Dealt with' : 'Put back in waiting'}
            </AdminPillButton>
            {r.done_at ? (
              <span className="text-[13px] text-warm-secondary">
                Dealt with {when(r.done_at)}
                {r.done_by_name ? ` by ${r.done_by_name}` : ''}
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function AdminMessagesPage({ api = realContactMessagesApi, dummy = false, banner }: { api?: ContactMessagesApi; dummy?: boolean; banner?: ReactNode }) {
  usePageMeta('Messages | Shikshaq Admin', 'Messages people sent from the contact page.');
  const { user, profile } = useAuth();
  const refreshCounts = useRefreshAdminCounts();
  const [waiting, setWaiting] = useState(true);
  const [rows, setRows] = useState<ContactMessageRow[]>([]);
  const [total, setTotal] = useState(0);
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const load = useCallback(async () => {
    setSettled(false);
    try {
      const r = await api.list(waiting, 0);
      setRows(r.rows);
      setTotal(r.total);
      setError(false);
    } catch {
      setRows([]);
      setError(true);
    }
    setSettled(true);
  }, [api, waiting]);

  const guard = useAdminGuard(dummy ? null : user, { redirectOnDenied: !dummy });
  const isAdmin = dummy || guard.isAdmin;
  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  async function loadOlder() {
    setLoadingOlder(true);
    try {
      const more = await api.list(waiting, rows.length);
      setRows((prev) => [...prev, ...more.rows.filter((m) => !prev.some((p) => p.id === m.id))]);
      setTotal(more.total);
    } catch {
      adminToast('Could not load older messages. Try again.');
    } finally {
      setLoadingOlder(false);
    }
  }

  async function setDone(r: ContactMessageRow, done: boolean) {
    setBusyId(r.id);
    try {
      await api.setDone(r.id, done);
      setRows((prev) => prev.filter((x) => x.id !== r.id));
      setTotal((t) => Math.max(0, t - 1));
      adminToast(done ? 'Moved to dealt with' : 'Back in waiting');
      refreshCounts();
    } catch {
      adminToast('That did not save. Try again.');
    } finally {
      setBusyId(null);
    }
  }

  const nav = buildAdminNav('messages');
  const signedIn = dummy ? 'admin@example.com' : user?.email ?? profile?.full_name ?? 'Signed-in admin';
  if (!dummy && guard.error) return <AdminGuardErrorState onRetry={guard.retry} />;
  if (!dummy && !guard.checkingAdmin && !isAdmin) return null;

  return (
    <AdminStack>
      <AdminHeader nav={nav} signedInEmail={signedIn} />
      <AdminPageIntroPanel page="messages" />
      {banner}
      <BentoPanel fill="card" className="px-[18px] py-[18px] lg:px-[18px] lg:py-[18px]">
        <div className="-mx-[18px]">
          <AdminPanelHeader title="Messages" meta={settled && !error ? `${total.toLocaleString('en-IN')} ${waiting ? 'waiting' : 'dealt with'}` : undefined} />
        </div>
        <div className="mb-4 flex gap-1.5" role="group" aria-label="Show">
          {([true, false] as const).map((w) => (
            <button
              key={String(w)}
              type="button"
              aria-pressed={waiting === w}
              onClick={() => setWaiting(w)}
              className={cn(
                'h-11 rounded-full px-4 text-[14px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                waiting === w ? 'bg-panel text-background' : 'bg-muted text-warm-secondary hover:text-foreground',
              )}
            >
              {w ? 'Waiting' : 'Dealt with'}
            </button>
          ))}
        </div>
        <MessagesBody rows={rows} settled={settled && isAdmin} error={error} waiting={waiting} busyId={busyId} onRetry={() => void load()} onDone={(r, d) => void setDone(r, d)} />
        {settled && !error && rows.length < total ? (
          <div className="mt-4">
            <AdminPillButton variant="secondary" busy={loadingOlder} onClick={() => void loadOlder()}>
              {loadingOlder ? 'Loading...' : `Load ${Math.min(CONTACT_PAGE, total - rows.length)} older`}
            </AdminPillButton>
          </div>
        ) : null}
      </BentoPanel>
      <AdminAuditNote />
    </AdminStack>
  );
}

export default function AdminMessages() {
  if (DummyAdminMessages && isDummyMode()) {
    return (
      <Suspense fallback={null}>
        <DummyAdminMessages />
      </Suspense>
    );
  }
  return <AdminMessagesPage />;
}
