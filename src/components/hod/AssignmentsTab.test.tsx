import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() }, auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } },
}));

import { BulkBar, OutcomePanel, SelectAllRow } from '@/components/hod/AssignmentsTab';
import { summariseBulk } from '@/lib/hod-bulk-assign';

/* No jsdom here: the three small views are rendered to markup, and the wiring in
   the tab itself is checked against its source, as the other HOD tests do. */

describe('Assignments: bulk views', () => {
  it('the bar says how many are ticked and names the choice of verifier', () => {
    const out = renderToStaticMarkup(
      <BulkBar count={3} options={[{ value: 'u1', label: 'Krish (Class 10)' }]} value="" onValue={() => {}} onAssign={() => {}} onClear={() => {}} progress={null} />,
    );
    expect(out).toContain('Assign 3 selected to');
    expect(out).toContain('aria-labelledby="bulk-bar-label"');
    expect(out).toContain('Krish (Class 10)');
    // No verifier chosen yet: the button is off.
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Assign<\/button>/);
  });

  it('while it runs the bar shows progress and cannot be pressed again', () => {
    const out = renderToStaticMarkup(
      <BulkBar count={12} options={[]} value="u1" onValue={() => {}} onAssign={() => {}} onClear={() => {}} progress={{ done: 4, total: 12 }} />,
    );
    expect(out).toContain('Assigning 4 of 12 papers...');
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"|<button[^>]*aria-busy="true"[^>]*disabled=""/);
  });

  it('says before Assign is pressed how many ticked papers this person cannot get', () => {
    const bar = (cannotTake: number) => renderToStaticMarkup(
      <BulkBar count={17} cannotTake={cannotTake} options={[{ value: 'u1', label: 'Checker (Class 9)' }]} value="u1" onValue={() => {}} onAssign={() => {}} onClear={() => {}} progress={null} />,
    );
    expect(bar(5)).toContain('5 of the 17 will stay here');
    expect(bar(5)).toContain('The other 12 will be given');
    expect(bar(17)).toContain('cannot get any of these');
    expect(bar(17)).toMatch(/<button[^>]*disabled=""[^>]*>Assign</);
    expect(bar(0)).not.toContain('bulk-cannot-take');
  });

  it('select all shows the count and the number ticked', () => {
    const out = renderToStaticMarkup(<SelectAllRow listLength={12} selectedCount={3} onChange={() => {}} />);
    expect(out).toContain('Select all 12');
    expect(out).toContain('3 selected');
    expect(out).not.toContain('checked=""');
  });

  it('the result is inside a polite live region, and lists each refusal by paper name', () => {
    const outcome = summariseBulk(
      [
        { paperId: 'a', label: 'Maths X 2019', ok: true },
        { paperId: 'b', label: 'Physics XII 2020', ok: false, error: 'Above their grade' },
      ],
      'Krish',
    );
    const out = renderToStaticMarkup(<OutcomePanel outcome={outcome} onDismiss={() => {}} />);
    expect(out).toContain('role="status"');
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain('Gave 1 of 2 papers to Krish. 1 was refused.');
    expect(out).toContain('Physics XII 2020');
    expect(out).toContain('Above their grade');
  });

  it('the live region is on the page even when there is no result yet', () => {
    const out = renderToStaticMarkup(<OutcomePanel outcome={null} onDismiss={() => {}} />);
    expect(out).toContain('aria-live="polite"');
    expect(out).not.toContain('Dismiss');
  });
});

describe('Assignments: the tab wiring', () => {
  const src = readFileSync('src/components/hod/AssignmentsTab.tsx', 'utf8');

  it('the primary button is orange and called Auto assign all, on the existing distribute call', () => {
    expect(src).toContain('Auto assign all');
    expect(src).not.toContain('Give out papers now');
    expect(src).not.toContain("actionToneClass('mint')");
    expect(src).toMatch(/api\.distribute\(\)/);
  });

  it('bulk assign uses the existing one-paper call and there is no Auto assign selected', () => {
    expect(src).toMatch(/runBulkAssign\(items, \(paperId\) => api\.assignPaper\(paperId, toId\)/);
    expect(src).not.toContain('Auto assign selected');
  });

  it('every paper row has a checkbox named after the paper', () => {
    expect(src).toMatch(/aria-label=\{`Select \$\{paperLabel\(p\)\}`\}/);
  });

  it('every give and move reads the assignments back and checks the paper is with the chosen person', () => {
    expect(src).toMatch(/const readAssignments = \(\) => qc\.fetchQuery\(\{ queryKey: ASSIGNMENTS_KEY\(scope\), queryFn: \(\) => api\.assignments\(\), staleTime: 0 \}\)/);
    expect(src).toMatch(/if \(list && !didLand\(list, verify\.give\)\)/);
    expect(src).toContain('notLandedMessage(verify.name)');
    // Assign to me, Assign (the picker) and Move / Take it myself: three callers, each with its own check.
    expect((src.match(/\{ give: \{ paperId: /g) ?? []).length).toBe(3);
  });

  it('a give that did not land shows the red alert and not the success message', () => {
    const act = src.slice(src.indexOf('async function act('), src.indexOf('const nameOf'));
    const redAt = act.indexOf('toast.error(message');
    const okAt = act.indexOf('toast.success(list ?');
    expect(redAt).toBeGreaterThan(-1);
    expect(okAt).toBeGreaterThan(redAt);
    expect(act).toContain('return false;');
    // The red banner the message goes into is an alert.
    expect(src).toMatch(/\{refusal \? \(\s*<div role="alert"/);
  });

  it('a bulk give counts what really landed and keeps the rest ticked', () => {
    expect(src).toContain('checkBulk(results, list, toId, targetName)');
    // Only the papers that landed lose their tick: refused ones, and ones this person could not be given, stay ticked.
    expect(src).toContain('checked.results.filter((r) => r.ok)');
    expect(src).toContain('filter((id) => !landed.has(id))');
    expect(src).toContain('setRefusal(checked.alert)');
  });

  it('the picker keeps its dropdown and button on one line at phone width', () => {
    expect(src).toMatch(/className="flex w-full items-center gap-1\.5 sm:inline-flex sm:w-auto"/);
    expect(src).toContain('min-w-0 flex-1');
  });
});
