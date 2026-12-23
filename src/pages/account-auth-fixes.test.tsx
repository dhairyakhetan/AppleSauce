import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { InAppBrowserNote } from '@/components/auth/InAppBrowserNote';

const read = (p: string) => readFileSync(p, 'utf8');

describe('sign-in and account fixes (source checks)', () => {
  it('Enter in the forgot-password box sends the reset email', () => {
    const auth = read('src/pages/Auth.tsx');
    expect(auth).toMatch(/if \(showForgotPassword\) return handleForgotPassword\(e\);/);
  });

  it('the sign-in page offers email first inside an app browser and keeps the Google button', () => {
    const auth = read('src/pages/Auth.tsx');
    expect(auth).toContain('runningInAppBrowser');
    expect(auth).toContain('<InAppBrowserNote />');
    expect(auth.match(/\{googleButton\}/g)?.length).toBe(2);
  });

  it('a signed-out visit to /account returns there after sign-in', () => {
    expect(read('src/pages/Account.tsx')).toContain("saveAuthRedirect('/account')");
  });

  it('the account menu and Account page no longer count the table nothing fills', () => {
    expect(read('src/components/Navbar.tsx')).not.toContain("from('paper_reads')");
    expect(read('src/pages/Account.tsx')).not.toContain("from('paper_reads')");
    expect(read('src/pages/Account.tsx')).toContain('loadMyPaperReads');
  });

  it('the teacher save asks for the row back, by one column, never *', () => {
    const td = read('src/pages/TeacherDashboard.tsx');
    expect(td).toContain(`.select('"Slug"')`);
    expect(td).toContain("from('teacher_comments_public').select('id', { count: 'exact', head: true })");
  });

  it('the auth context hands out one memoised value', () => {
    const ctx = read('src/lib/auth-context.tsx');
    expect(ctx).toContain('useMemo<AuthContextType>');
    expect(ctx).not.toContain('<AuthContext.Provider value={{');
  });

  it('the in-app note says what to do and offers a link to copy', () => {
    const html = renderToStaticMarkup(<InAppBrowserNote />);
    expect(html).toContain('Open in browser');
    expect(html).toContain('Copy link');
    expect(html).not.toMatch(/[\u2013\u2014]/);
  });
});
