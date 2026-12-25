import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageForRoute } from './page-for-route';
import { routeChunkTags, type Manifest } from '../../scripts/route-chunks';

/* Each prerendered page names the code its route needs (scripts/route-chunks.ts). A wrong name costs a visitor a
   download they do not need, so the table is held against App.tsx here. */

const root = resolve(__dirname, '../..');
const app = readFileSync(resolve(root, 'src/App.tsx'), 'utf8');

const CASES: Array<[string, string | null]> = [
  ['/', 'Index'],
  ['/all-tuition-teachers-in-kolkata', 'Browse'],
  ['/maths-tuition-teachers-in-kolkata', 'SubjectPage'],
  ['/environmental-science-tuition-teachers-in-kolkata', 'SubjectPage'],
  ['/cbse-ncert-tuition-teachers-in-kolkata', 'BoardPage'],
  ['/maths-tuition-teachers-in-salt-lake', 'LocalityPage'],
  ['/tuition-teachers/ashok-singh', 'TeacherProfile'],
  ['/past-papers', 'PastPapers'],
  ['/past-papers/0c9771', 'BankPaper'],
  ['/school/don-bosco', 'SchoolPage'],
  ['/schools', 'SchoolsPage'],
  ['/blog', 'Blog'],
  ['/blog/some-article', 'BlogPost'],
  ['/about', 'About'],
  ['/tuition-teachers/a/whatsapp-click', null],
  ['/no-such-page', null],
];

describe('pageForRoute', () => {
  it.each(CASES)('%s opens %s', (route, page) => {
    expect(pageForRoute(route)).toBe(page);
  });

  it('names only pages App.tsx loads lazily, from files that exist', () => {
    for (const page of new Set(CASES.map(([, p]) => p).filter((p): p is string => Boolean(p)))) {
      expect(existsSync(resolve(root, `src/pages/${page}.tsx`)), page).toBe(true);
      expect(app).toContain(`import("./pages/${page}")`.replace('./pages/SchoolPage', '@/pages/SchoolPage'));
    }
  });
});

describe('routeChunkTags', () => {
  const manifest: Manifest = {
    'index.html': { file: 'assets/index-1.js', isEntry: true, imports: ['_react-1.js'] },
    '_react-1.js': { file: 'assets/react-1.js' },
    '_math-1.js': { file: 'assets/math-1.js', css: ['assets/math-1.css'] },
    'src/pages/BankPaper.tsx': { file: 'assets/BankPaper-1.js', imports: ['index.html', '_react-1.js', '_math-1.js'] },
  };
  const template = '<script src="/assets/index-1.js"></script><link href="/assets/react-1.js">';

  it('asks for the route and what it imports, not for what the page already has', () => {
    const tags = routeChunkTags(manifest, '/past-papers/0c9771', template);
    expect(tags).toContain('href="/assets/BankPaper-1.js"');
    expect(tags).toContain('href="/assets/math-1.js"');
    expect(tags).toContain('rel="preload" as="style" crossorigin fetchpriority="low" href="/assets/math-1.css"');
    expect(tags).not.toContain('index-1.js');
    expect(tags).not.toContain('react-1.js');
  });

  it('asks for the home page code at normal priority, unlike every other page', () => {
    const home: Manifest = { 'src/pages/Index.tsx': { file: 'assets/Index-1.js' } };
    expect(routeChunkTags(home, '/', template)).toBe('<link rel="modulepreload" crossorigin href="/assets/Index-1.js" />');
  });

  it('finds a page that other pages import too, which the manifest files under its built name', () => {
    const shared: Manifest = {
      '_Browse-1.js': { file: 'assets/Browse-1.js', name: 'Browse', isDynamicEntry: true, imports: ['index.html', '_card-1.js'] },
      '_card-1.js': { file: 'assets/card-1.js', name: 'card' },
      'index.html': { file: 'assets/index-1.js', name: 'index', isEntry: true },
    };
    const tags = routeChunkTags(shared, '/all-tuition-teachers-in-kolkata', template);
    expect(tags).toContain('href="/assets/Browse-1.js"');
    expect(tags).toContain('href="/assets/card-1.js"');
  });

  it('adds nothing without a manifest, for an unknown route, or for a page the build does not have', () => {
    expect(routeChunkTags(null, '/', template)).toBe('');
    expect(routeChunkTags(manifest, '/no-such-page', template)).toBe('');
    expect(routeChunkTags(manifest, '/about', template)).toBe('');
  });
});
