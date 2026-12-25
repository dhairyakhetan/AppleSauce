import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roleGate } from './role-gate';

const at = (from: string, skipped = false) => ({ from, skipped });

describe('roleGate', () => {
  it('asks a person with no role once, and remembers where they were', () => {
    expect(roleGate({ role: null }, at('/tuition-teachers/a-teacher'))).toBe(
      '/select-role?redirect=%2Ftuition-teachers%2Fa-teacher',
    );
    expect(roleGate(null, at('/'))).toBe('/select-role');
  });

  it('lets a person who pressed "Skip for now" stay on any page', () => {
    expect(roleGate({ role: null }, at('/', true))).toBeNull();
    expect(roleGate({ role: null }, at('/tuition-teachers/a-teacher', true))).toBeNull();
  });

  it('never stops a student or a guardian', () => {
    expect(roleGate({ role: 'student' }, at('/'))).toBeNull();
    expect(roleGate({ role: 'guardian' }, at('/account'))).toBeNull();
  });

  it('still asks a teacher for the terms, even after a skip', () => {
    expect(roleGate({ role: 'teacher', terms_agreement: false }, at('/account', true))).toBe(
      '/teacher-terms-agreement?redirect=%2Faccount',
    );
    expect(roleGate({ role: 'teacher', terms_agreement: true }, at('/'))).toBeNull();
  });
});

/* The endless loop was not in the rule, it was in the memory: the screens saved
   the answer to the database and never told the app, so the guard kept reading
   the old one. These two screens must hand the saved answer over. */
describe('the screens that save the answer tell the app', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

  it('role picker', () => {
    const src = read('../pages/SelectRole.tsx');
    expect(src).toMatch(/applyProfilePatch\(\{ role/);
    expect(src).toMatch(/markRoleSkipped\(user\.id\)/);
  });

  it('teacher terms', () => {
    expect(read('../pages/TeacherTermsAgreement.tsx')).toMatch(/applyProfilePatch\(\{ terms_agreement: true \}\)/);
  });

  it('Browse uses the shared guard, not a copy of it', () => {
    const src = read('../pages/Browse.tsx');
    expect(src).toMatch(/useRequireRole\(\)/);
    expect(src).not.toMatch(/navigate\('\/select-role'/);
  });
});
