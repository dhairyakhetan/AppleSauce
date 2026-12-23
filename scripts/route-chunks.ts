import * as fs from 'fs';
import * as path from 'path';

/**
 * Names, in a prerendered page's <head>, the code its own route is about to need.
 *
 * Every page of the app is its own chunk, and the browser only learnt which one it
 * wanted after downloading and running the main chunk: two downloads one after the
 * other, the slowest part of a first visit on a phone. The prerender knows the
 * route, and Vite's manifest knows the chunk and everything it imports, so the page
 * can ask for them at once. `fetchpriority="low"` keeps the main chunk first in line,
 * except on the home page: its code was part of the main chunk before, and asked for
 * late it arrived a second later (measured on a slow phone line, 23 Dec 2026: home
 * 8.6 s to 7.8 s with normal priority, 9.1 s with low; papers 8.9 s to 7.2 s with low).
 *
 * Only a hint: a route missing here, or a missing manifest, just means the old order.
 */

interface ManifestChunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  css?: string[];
}
export type Manifest = Record<string, ManifestChunk>;

export const MANIFEST_FILE = path.join('.vite', 'manifest.json');

const SUFFIX = '-tuition-teachers-in-kolkata';
const BOARD_SLUGS = new Set(['cbse-ncert', 'icse', 'igcse', 'international-board', 'state-board']);

const EXACT: Record<string, string> = {
  '/': 'Index',
  '/all-tuition-teachers-in-kolkata': 'Browse',
  '/past-papers': 'PastPapers',
  '/schools': 'SchoolsPage',
  '/subjects': 'SubjectsPage',
  '/blog': 'Blog',
  '/about': 'About',
  '/contact': 'Contact',
  '/faq': 'FAQ',
  '/join': 'Join',
  '/submit-a-paper': 'SubmitPaper',
  '/recommend-teacher': 'RecommendTeacher',
  '/updates': 'Updates',
  '/privacy-policy': 'PrivacyPolicy',
  '/terms-of-service': 'TermsOfService',
};

/** The page file (under src/pages) a prerendered address opens, or null when it is not in the table. Pure. */
export function pageForRoute(routePath: string): string | null {
  if (EXACT[routePath]) return EXACT[routePath];
  if (/^\/tuition-teachers\/[^/]+$/.test(routePath)) return 'TeacherProfile';
  if (/^\/past-papers\/[^/]+$/.test(routePath)) return 'BankPaper';
  if (/^\/school\/[^/]+$/.test(routePath)) return 'SchoolPage';
  if (/^\/blog\/[^/]+$/.test(routePath)) return 'BlogPost';
  if (routePath.endsWith(SUFFIX)) {
    return BOARD_SLUGS.has(routePath.slice(1, -SUFFIX.length)) ? 'BoardPage' : 'SubjectPage';
  }
  if (/^\/[a-z-]+-tuition-teachers-in-[a-z-]+$/.test(routePath)) return 'LocalityPage';
  return null;
}

/** A manifest key and everything it imports straight away (not what it loads later). */
function closure(manifest: Manifest, key: string, seen = new Set<string>()): Set<string> {
  const chunk = manifest[key];
  if (!chunk || seen.has(key)) return seen;
  seen.add(key);
  for (const next of chunk.imports ?? []) closure(manifest, next, seen);
  return seen;
}

/** The <link> tags for one route, '' when there is nothing to add. Files the template already asks for are left out. */
export function routeChunkTags(manifest: Manifest | null, routePath: string, template: string): string {
  const page = pageForRoute(routePath);
  if (!manifest || !page) return '';
  const key = `src/pages/${page}.tsx`;
  if (!manifest[key]) return '';
  const js: string[] = [];
  const css = new Set<string>();
  for (const k of closure(manifest, key)) {
    const chunk = manifest[k];
    if (!template.includes(`/${chunk.file}"`)) js.push(chunk.file);
    for (const c of chunk.css ?? []) if (!template.includes(`/${c}"`)) css.add(c);
  }
  const priority = routePath === '/' ? '' : ' fetchpriority="low"';
  return [
    ...[...css].map((f) => `<link rel="preload" as="style" crossorigin${priority} href="/${f}" />`),
    ...js.map((f) => `<link rel="modulepreload" crossorigin${priority} href="/${f}" />`),
  ].join('');
}

/** Vite's manifest for this build, or null when it was not written. */
export function readManifest(dist: string): Manifest | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dist, MANIFEST_FILE), 'utf8')) as Manifest;
  } catch {
    return null;
  }
}
