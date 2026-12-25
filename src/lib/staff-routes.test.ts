import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STAFF_ROUTE_PREFIXES, isStaffPath } from './staff-routes';

const robots = readFileSync(resolve(__dirname, '../../public/robots.txt'), 'utf8');
const disallowed = robots
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l.startsWith('Disallow:'))
  .map((l) => l.slice('Disallow:'.length).trim());

describe('staff routes stay out of search', () => {
  it.each(STAFF_ROUTE_PREFIXES)('robots.txt blocks %s and everything under it', (prefix) => {
    expect(disallowed).toContain(prefix);
    expect(disallowed).toContain(`${prefix}/*`);
  });

  it('robots.txt still blocks /admin', () => {
    expect(disallowed).toContain('/admin');
  });

  it('every staff route in App.tsx is covered by a prefix', () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8');
    const paths = [...app.matchAll(/<Route path="(\/(?:admin|checker|hod|teacher-review|games)[^"]*)"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(isStaffPath(p.replace(/\/\*$/, ''))).toBe(true);
  });

  it('isStaffPath matches staff pages only', () => {
    expect(isStaffPath('/admin')).toBe(true);
    expect(isStaffPath('/admin/library/abc')).toBe(true);
    expect(isStaffPath('/admins')).toBe(false);
    expect(isStaffPath('/checker')).toBe(true);
    expect(isStaffPath('/checker/help')).toBe(true);
    expect(isStaffPath('/hod/pipeline/')).toBe(true);
    expect(isStaffPath('/teacher-review')).toBe(true);
    expect(isStaffPath('/games/write')).toBe(true);
    expect(isStaffPath('/')).toBe(false);
    expect(isStaffPath('/past-papers')).toBe(false);
    expect(isStaffPath('/hodgepodge')).toBe(false);
    expect(isStaffPath('/tuition-teachers/checker')).toBe(false);
  });
});
