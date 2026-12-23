import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALITY_PAGE_PATHS } from '@/content/locality-paths.generated';

/* vercel.json sends the addresses the app really has to the app shell, and
   every other address to dist/404.html (a copy of the shell, written by
   scripts/prerender.ts), which Vercel serves with a real 404 status. So a route
   missing from the pattern still WORKS for a person (the same app loads) and only
   its status is wrong. This test keeps the pattern and the routes in step: it
   reads every path out of src/App.tsx and fails when one is not matched. */

const root = resolve(__dirname, '../..');
const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')) as {
  rewrites: Array<{ source: string; destination: string }>;
  headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
};
const app = readFileSync(resolve(root, 'src/App.tsx'), 'utf8');

const shellRule = vercel.rewrites.find((r) => r.destination === '/app-shell.html');
const SHELL = new RegExp(`^${shellRule?.source ?? '(?!)'}$`);

/** Routes the app has that are not meant to be matched. */
const SKIPPED = new Set(['*', '/404', '/__sandbox', '/']);

function samples(routePath: string): string[] {
  const filled = routePath.replace(/:[A-Za-z]+/g, 'sample-1');
  if (filled.endsWith('/*')) return [filled.slice(0, -2), `${filled.slice(0, -2)}/deep/page`];
  return [filled];
}

describe('vercel.json rewrites', () => {
  it('has a rule for the app shell', () => {
    expect(shellRule).toBeDefined();
  });

  it('keeps the api rule first, so the chat endpoint is reached before the shell rule', () => {
    expect(vercel.rewrites[0]).toEqual({ source: '/api/(.*)', destination: '/api/$1' });
    expect(vercel.rewrites[1]).toBe(shellRule);
  });

  it('matches every route in src/App.tsx', () => {
    const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => !SKIPPED.has(p));
    expect(routes.length).toBeGreaterThan(80);
    const missed = routes.flatMap(samples).filter((p) => !SHELL.test(p));
    expect(missed).toEqual([]);
  });

  it('matches a route typed with a slash at the end', () => {
    expect(['/about/', '/checker/', '/past-papers/', '/games/'].filter((p) => !SHELL.test(p))).toEqual([]);
  });

  it('matches every locality page', () => {
    expect(LOCALITY_PAGE_PATHS.length).toBeGreaterThan(0);
    expect(LOCALITY_PAGE_PATHS.filter((p) => !SHELL.test(p))).toEqual([]);
  });

  it.each([
    '/no-such-page',
    '/tuition-teachers',
    '/tuition-teachers/a/b',
    '/past-papers/a/b',
    '/wp-login.php',
    '/random-tuition-teachers-in-kolkata',
    '/maths-tuition-teachers-in-nowhere',
    '/about/extra',
    '/administrator',
    '/404',
    '/dashboard',
    '/dashboard/other',
    '/abouts',
  ])('does not match the made-up address %s', (p) => {
    expect(SHELL.test(p)).toBe(false);
  });

  it('does not match the home page (a real file serves it) or a file under assets', () => {
    expect(SHELL.test('/')).toBe(false);
    expect(SHELL.test('/assets/index-abc.js')).toBe(false);
  });
});

describe('answers for unmatched addresses', () => {
  it('the build writes 404.html as a copy of the app shell', () => {
    const src = readFileSync(resolve(root, 'scripts/prerender.ts'), 'utf8');
    expect(src).toMatch(/404\.html/);
    expect(src).toMatch(/NOT_FOUND_PATH,\s*pristineTemplate/);
  });
});

describe('response headers', () => {
  const all = vercel.headers.find((h) => h.source === '/(.*)')!.headers;

  it('turns off camera and microphone, and leaves location alone', () => {
    const policy = all.find((h) => h.key === 'Permissions-Policy');
    expect(policy?.value).toBe('camera=(), microphone=()');
    expect(policy?.value).not.toMatch(/geolocation/);
  });

  it('keeps the earlier headers', () => {
    expect(all.map((h) => h.key)).toEqual(
      expect.arrayContaining(['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options']),
    );
  });
});
