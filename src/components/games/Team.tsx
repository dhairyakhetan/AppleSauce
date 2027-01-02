import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, UserPlus } from 'lucide-react';
import type { GamesApi } from '@/lib/games/api';
import { looksLikeEmail } from '@/lib/email-shape';
import { ROLE_NAMES, type GamesRole, type Person, type Target, type TeamActivity } from '@/lib/games/rows';
import { cn } from '@/lib/utils';
import { btn, CARD, chip, useEdgeFade } from './helpers';
import { offerUndo } from './Undo';
import { Picker, type PickerOption } from './Picker';
import { Empty, FadeAway, Loading, Reveal } from './shared';
import { TeamTarget } from './TeamTarget';

/* The games team: who may open the games pages, and what they may do there. Only emails on this list get in; signing
   in to Shikshaq doesn't add anyone. Admins add someone by email (they needn't have signed in yet), change a role, or
   take someone off; the moderator stays an admin and can't be removed. The database checks all of it. A change shows the
   next time the person opens or refreshes a games page. HoDs open this page too, to see what each person has approved and
   rejected (the last 7 days and all time); only admins see the controls to add, change or remove. */

const ROLE_HINT: Record<GamesRole, string> = {
  member: 'writes questions, sends them for approval, and approves or rejects what others wrote',
  hod: 'also checks everything waiting, and sees what each person has decided',
  admin: 'also manages this list',
};
const ROLES: PickerOption[] = (['member', 'hod', 'admin'] as const).map((r) => ({ value: r, label: ROLE_NAMES[r] }));

/** What each person has decided: approved and rejected, since the target's last reset (with no target, the last 7 days) and
 * all time. */
function ActivityTable({ rows }: { rows: TeamActivity[] }) {
  // the database says which it counted
  const recent = rows.some((r) => r.since) ? 'Since reset' : 'Last 7 days';
  const head = 'px-3 py-2 text-right text-[12px] font-semibold text-warm-secondary';
  const cell = 'px-3 py-2.5 text-right text-[14px] tabular-nums text-foreground';
  // on a phone the table is wider than the screen: it scrolls sideways, fading at the edge with more beyond it
  const fade = useEdgeFade<HTMLDivElement>();
  return (
    <div className="flex flex-col gap-1.5">
    <div className={cn(CARD, 'overflow-hidden')}>
    <div ref={fade.ref} style={fade.style} className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse">
        <caption className="sr-only">Questions each person has approved and rejected</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" rowSpan={2} className="px-4 py-2 text-left align-bottom text-[12px] font-semibold text-warm-secondary">Person</th>
            <th scope="colgroup" colSpan={2} className="px-3 pt-2 text-center text-[12px] font-semibold text-foreground">{recent}</th>
            <th scope="colgroup" colSpan={2} className="px-3 pt-2 text-center text-[12px] font-semibold text-foreground">All time</th>
          </tr>
          <tr className="border-b border-border">
            <th scope="col" className={head}>Approved</th><th scope="col" className={head}>Rejected</th>
            <th scope="col" className={head}>Approved</th><th scope="col" className={head}>Rejected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.email} className="border-b border-border last:border-0">
              <th scope="row" className="px-4 py-2.5 text-left font-normal">
                <p className="truncate text-[14px] font-semibold text-foreground">{p.name ?? p.email}</p>
                <p className="text-[12px] text-warm-meta">{ROLE_NAMES[p.role]}</p>
              </th>
              <td className={cell}>{p.approvedWeek}</td><td className={cell}>{p.rejectedWeek}</td>
              <td className={cell}>{p.approvedAll}</td><td className={cell}>{p.rejectedAll}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
    {fade.edge.right && <p className="px-1 text-[12px] text-warm-meta">Swipe the table sideways for All time.</p>}
    </div>
  );
}

export function Team({ api, me, canManage = true, active = true }: { api: GamesApi; me: string; /** Admins: add, change and remove people. HoDs see only what each person has decided. */ canManage?: boolean;
  /** On screen: the games pages stay mounted, so the counts are read again each time Team comes back and every 30 seconds while it shows. */ active?: boolean }) {
  const [activity, setActivity] = useState<TeamActivity[] | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<GamesRole>('member');
  // the list of everyone on the team opens from its button (owner, 20 December 2026)
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  /** The team's target: undefined while loading or when the database doesn't have it yet (games_pending.sql part 3). */
  const [target, setTarget] = useState<Target | null | undefined>(undefined);
  const [targetKnown, setTargetKnown] = useState(false);


  const load = useCallback(() => Promise.all([
    canManage ? api.loadPeople().then(setPeople) : Promise.resolve(),
    api.loadTeamActivity().then(setActivity),
  ]).then(() => setError(''), (e: Error) => setError(e.message)), [api, canManage]);
  // read each time Team comes on screen and every 30 seconds while it shows (it used to be read once, so approvals made
  // after the page first loaded never showed: "0/6" until a reload, 2 January 2027). A new target also reloads the table below.
  useEffect(() => {
    if (!active) return;
    let live = true;
    const read = () => api.loadTarget().then((t) => { if (live) { setTarget(t); setTargetKnown(t !== undefined); } }, () => { if (live) setTargetKnown(false); });
    // "What each person has decided" too: it used to be read only when the target changed, so it stood still as well
    const both = () => { void read(); void load(); };
    both();
    const every = setInterval(both, 30_000);
    return () => { live = false; clearInterval(every); };
  }, [api, active, load]);

  /** Runs a change, then shows the list as the database now has it. */
  const change = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote('');
    setError('');
    try {
      await run();
      setNote(done);
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const mail = email.trim().toLowerCase();
    if (!looksLikeEmail(mail)) { setNote(''); setError("That doesn't look like an email address."); return; }
    // (a role is changed in the list below, never by adding someone again, so no one is promoted or demoted by accident)
    const was = people?.find((p) => p.email === mail);
    if (was) { setError(''); setNote(`${was.name ?? mail} is already on the games team as ${ROLE_NAMES[was.role]}. To change their role, use the list below.`); setListOpen(true); return; }
    const done = `${mail} is now on the games team as ${ROLE_NAMES[role]}.`;
    // the role goes back to Member, so the next person isn't made an HoD or admin by accident
    if (await change(() => api.setPersonRole(mail, role), done)) { setEmail(''); setRole('member'); }
  };
  const remove = (p: Person) => {
    void change(() => api.removePerson(p.email), '').then((ok) => {
      if (ok) offerUndo(`${p.name ?? p.email} taken off the games team`, () => { void change(() => api.setPersonRole(p.email, p.role), ''); });
    });
  };

  const stats = (
    <section aria-labelledby="stats-h" className="flex flex-col gap-3">
      <h2 id="stats-h" className="text-[15px] font-semibold text-foreground">What each person has decided</h2>
      {!activity ? (error ? null : <Loading label="Loading what each person has decided" />) : <ActivityTable rows={activity} />}
      {!canManage && error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}
    </section>
  );
  const goal = targetKnown && <TeamTarget api={api} target={target ?? null} onChange={(t) => { setTarget(t); void load(); }} />;
  if (!canManage) return <div className="flex flex-col gap-4">{goal}{stats}</div>;

  return (
    <div className="flex flex-col gap-4">
      {goal}
      {stats}
      <section aria-labelledby="add-h" className={cn(CARD, 'flex flex-col gap-3 p-4 sm:p-6')}>
        <h2 id="add-h" className="text-[15px] font-semibold text-foreground">Add someone</h2>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (email.trim()) void add(); else { setNote(''); setError('Type their Google email first.'); } }}>
          <label className="flex min-w-[220px] flex-1 flex-col gap-1">
            <span className="text-[12px] font-semibold text-warm-secondary">Their Google email</span>
            <input type="email" autoComplete="off" placeholder="name@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
              className="h-11 w-full rounded-full bg-card px-4 text-base text-foreground placeholder:text-warm-label outline-none ring-1 ring-border focus-visible:ring-2 focus-visible:ring-focus sm:text-sm" />
          </label>
          <div className="flex flex-col gap-1">
            <label htmlFor="add-role" className="text-[12px] font-semibold text-warm-secondary">Role</label>
            <Picker id="add-role" label="Role" value={role} options={ROLES} onPick={(r) => setRole(r as GamesRole)} />
          </div>
          <button type="submit" className={btn('brand')} disabled={busy}><UserPlus aria-hidden /> Add</button>
        </form>
        <p className="max-w-prose text-[13px] text-warm-secondary">
          A <b className="text-foreground">member</b> {ROLE_HINT.member}; an <b className="text-foreground">HoD</b> {ROLE_HINT.hod}; an <b className="text-foreground">admin</b> {ROLE_HINT.admin}.
        </p>
        {note && <FadeAway key={note} onGone={() => setNote('')}><p className="rounded-2xl bg-mint px-4 py-3 text-[14px] text-foreground" role="status">{note}</p></FadeAway>}
        {error && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-[14px] text-foreground" role="alert">{error}</p>}
      </section>

      <section aria-labelledby="team-h" className="flex flex-col gap-3">
        <h2 id="team-h" className="text-[15px] font-semibold text-foreground">
          <button type="button" aria-expanded={listOpen} aria-controls="team-list" onClick={() => setListOpen((o) => !o)}
            className={cn(btn('card'), 'gap-2')}>
            On the games team{people ? ` (${people.length})` : ''}
            <ChevronDown aria-hidden className={cn('size-4 transition-transform duration-200', listOpen && 'rotate-180')} />
          </button>
        </h2>
        <Reveal open={listOpen}>
        <div id="team-list">
        {!people ? (error ? null : <Loading label="Loading the team" />) : !people.length ? <Empty>Nobody is on the games team yet.</Empty> : (
          <ul className={cn(CARD, 'flex flex-col divide-y divide-border overflow-hidden')}>
            {people.map((p) => {
              const locked = p.email === me.toLowerCase() || p.moderator;
              return (
                <li key={p.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-foreground">{p.name ?? p.email}</p>
                    {p.name && <p className="truncate text-[12px] text-warm-meta">{p.email}</p>}
                  </div>
                  {locked ? (
                    <span className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold', p.role === 'admin' ? 'bg-brand-subtle text-brand-deep' : 'bg-muted text-warm-secondary')}>
                      {ROLE_NAMES[p.role]} ({p.email === me.toLowerCase() ? 'you' : 'moderator'})
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Picker label={`Role for ${p.email}`} value={p.role} options={ROLES} disabled={busy}
                        onPick={(v) => { const r = v as GamesRole; if (r !== p.role) void change(() => api.setPersonRole(p.email, r), `${p.name ?? p.email} is now ${ROLE_NAMES[r]}.`); }} />
                      <button type="button" className={chip('card', 'text-destructive')} disabled={busy} onClick={() => remove(p)}>Remove</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        </div>
        </Reveal>
      </section>
    </div>
  );
}
