import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { onSignOut, runSignOutCleaners } from '@/lib/sign-out-cleanup';
import { readSavedDraft, saveDraft } from '@/lib/fix-requests';

/* Signing out must forget what staff screens hold in memory, without the page every visitor opens first having to
   download those screens' code. */

describe('sign-out cleanup', () => {
  it('forgets a half typed request, because the requests file registers itself', () => {
    saveDraft({ title: 'half typed' } as never);
    expect(readSavedDraft()).not.toBeNull();
    runSignOutCleaners();
    expect(readSavedDraft()).toBeNull();
  });

  it('one cleaner that fails never stops the others', () => {
    const after = vi.fn();
    const off1 = onSignOut(() => { throw new Error('no'); });
    const off2 = onSignOut(after);
    expect(() => runSignOutCleaners()).not.toThrow();
    expect(after).toHaveBeenCalledTimes(1);
    off1();
    off2();
    runSignOutCleaners();
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('the answer queue registers itself, and sign-out runs every cleaner', () => {
    expect(readFileSync('src/lib/checker-outbox.ts', 'utf8')).toContain('onSignOut(resetOutboxRegistry);');
    const auth = readFileSync('src/lib/auth-context.tsx', 'utf8');
    expect(auth).toContain('runSignOutCleaners();');
    expect(auth).toContain('clearAllDrafts();');
  });

  it('the first download stays free of staff code', () => {
    const auth = readFileSync('src/lib/auth-context.tsx', 'utf8');
    expect(auth).not.toMatch(/from '@\/lib\/(checker-outbox|checker-drafts|fix-requests)'/);
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).not.toMatch(/^import .*(legacy-routes|\.\/pages\/)/m);
    expect(readFileSync('src/components/Navbar.tsx', 'utf8')).not.toContain("from '@/components/ProductTour'");
    expect(readFileSync('src/hooks/useGamesRoleBadge.ts', 'utf8')).not.toMatch(/^import \{ realGamesApi/m);
  });
});
