import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/* A like is private to the person who gave it (22 Dec 2026). The database lets a person read only their own rows in
   teacher_upvotes, so a screen that counts that table shows 0 or 1 instead of the real number, with no error.
   Every count comes from teacher_upvote_stats. */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : [],
  );

describe('likes stay private', () => {
  it('only the like button and the admin screen touch the list of likes', () => {
    const users = files('src').filter((f) => /from\(\s*['"]teacher_upvotes['"]/.test(readFileSync(f, 'utf8')));
    expect(users.map((f) => f.replace(/\\/g, '/')).sort()).toEqual(['src/lib/reviews-admin-api.ts', 'src/lib/upvotes-context.tsx']);
  });

  it('the teacher dashboard reads the total', () => {
    expect(readFileSync('src/pages/TeacherDashboard.tsx', 'utf8')).toMatch(/from\('teacher_upvote_stats'\)\.select\('upvote_count'\)/);
  });
});
