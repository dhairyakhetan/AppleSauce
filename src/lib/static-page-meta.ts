import { ROUTE_META } from '../content/route-meta';
import { BLOG_ARTICLES, BLOG_PATH, type BlogArticle } from '../content/blog';

/**
 * Title, description and heading for the static pages and blog articles that
 * scripts/prerender.ts writes as their own HTML files.
 *
 * Before this, these routes (/about, /contact, /join, /more, /privacy-policy,
 * /terms-of-service, /recommend-teacher, /submit-a-paper and every
 * /blog/<slug>) were listed in the sitemap but served the neutral shell, so a
 * crawler that does not run JavaScript read the HOME title and description on
 * every one. The page components set the same strings at runtime from the same
 * source (ROUTE_META, and the article list), so the two cannot disagree.
 *
 * Pure on purpose: no network, no files, nothing that could carry question
 * text or a contact. Only copy that is already public on the pages.
 */

export interface StaticPageMeta {
  path: string;
  title: string;
  description: string;
  /** Visible heading for the prerendered body (the title without the brand suffix). */
  heading: string;
  /** Breadcrumb trail under Home, as [name, path] pairs. */
  trail: Array<[string, string]>;
}

/** The sitemap's static routes, in the order they are written. */
export const STATIC_PAGE_ROUTES: ReadonlyArray<{ path: string; key: keyof typeof ROUTE_META; crumb: string }> = [
  { path: '/about', key: 'about', crumb: 'About' },
  { path: '/contact', key: 'contact', crumb: 'Contact' },
  { path: '/join', key: 'join', crumb: 'Join as a teacher' },
  { path: '/more', key: 'more', crumb: 'Help' },
  { path: '/privacy-policy', key: 'privacy', crumb: 'Privacy policy' },
  { path: '/terms-of-service', key: 'terms', crumb: 'Terms of service' },
  { path: '/recommend-teacher', key: 'recommendTeacher', crumb: 'Recommend a teacher' },
  { path: '/submit-a-paper', key: 'submitPaper', crumb: 'Submit a paper' },
];

const BRAND_SUFFIX = / \| Shikshaq$/;

/** "Privacy Policy | Shikshaq" -> "Privacy Policy". */
export function headingFromTitle(title: string): string {
  return title.replace(BRAND_SUFFIX, '').trim();
}

export function blogArticleMeta(article: BlogArticle): StaticPageMeta {
  const path = `${BLOG_PATH}/${article.slug}`;
  return {
    path,
    // Same string BlogPost.tsx passes to SEOHead.
    title: `${article.title} | Shikshaq`,
    description: article.description,
    heading: article.title,
    trail: [['Reading', BLOG_PATH], [article.title, path]],
  };
}

export function staticPageMetas(articles: readonly BlogArticle[] = BLOG_ARTICLES): StaticPageMeta[] {
  const pages: StaticPageMeta[] = STATIC_PAGE_ROUTES.map(({ path, key, crumb }) => {
    const meta = ROUTE_META[key] as { title: string; description: string };
    return {
      path,
      title: meta.title,
      description: meta.description,
      heading: headingFromTitle(meta.title),
      trail: [[crumb, path]],
    };
  });
  return [...pages, ...articles.map(blogArticleMeta)];
}
