import { readFileSync } from 'node:fs';
import { Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { lazyPage, preloadPage } from '@/lib/lazy-page';

const Hello = () => <p>hello</p>;
const show = (Page: React.ComponentType) => renderToString(<Suspense fallback={<i>wait</i>}><Page /></Suspense>);

describe('lazyPage', () => {
  it('waits the first time, and draws at once when its code has arrived', async () => {
    const Page = lazyPage('TestOne', async () => ({ default: Hello }));
    expect(show(Page)).toContain('wait');
    await preloadPage('TestOne');
    expect(show(Page)).toContain('hello');
    expect(show(Page)).not.toContain('wait');
  });

  it('fetches once however often it is asked, and tries again after a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: Hello });
    lazyPage('TestTwo', load);
    await expect(preloadPage('TestTwo')).rejects.toThrow('offline');
    await Promise.all([preloadPage('TestTwo'), preloadPage('TestTwo')]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a name nobody knows is ignored', async () => {
    await expect(preloadPage('NoSuchPage')).resolves.toBeUndefined();
  });
});

describe('the names used in App.tsx', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  const pages = [...app.matchAll(/const (\w+) = lazyPage\("(\w+)", \(\) => import\("(?:\.\/|@\/)pages\/([\w/-]+)"\)\)/g)];

  it('each page is filed under its own name', () => {
    expect(pages.length).toBeGreaterThan(40);
    for (const [, constant, name] of pages) expect(name).toBe(constant);
    expect(new Set(pages.map((p) => p[2])).size).toBe(pages.length);
  });

  it('every page that is fetched ahead of time is one of them', () => {
    const names = new Set(pages.map((p) => p[2]));
    const prefetch = readFileSync('src/lib/route-prefetch.ts', 'utf8');
    const asked = [...prefetch.matchAll(/\['[^']+', '(\w+)'/g)].map((m) => m[1]);
    expect(asked.length).toBeGreaterThan(20);
    for (const name of asked) expect(names.has(name), name).toBe(true);
    const first = readFileSync('src/lib/page-for-route.ts', 'utf8');
    for (const [, name] of first.matchAll(/'([A-Z]\w+)'/g)) expect(names.has(name), name).toBe(true);
  });
});
