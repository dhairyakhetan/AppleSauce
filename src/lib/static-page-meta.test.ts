import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BLOG_ARTICLES } from '../content/blog';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE } from './seo-defaults';
import { STATIC_PAGE_ROUTES, blogArticleMeta, headingFromTitle, staticPageMetas } from './static-page-meta';

describe('static page and blog meta for the prerender', () => {
  const metas = staticPageMetas();

  it('covers every static route the sitemap lists, plus every blog article', () => {
    const sitemap = readFileSync(resolve(__dirname, '../../scripts/generate-sitemap.ts'), 'utf8');
    for (const { path } of STATIC_PAGE_ROUTES) {
      expect(sitemap).toContain(`'${path}'`);
      expect(metas.some((m) => m.path === path)).toBe(true);
    }
    expect(metas.length).toBe(STATIC_PAGE_ROUTES.length + BLOG_ARTICLES.length);
    for (const a of BLOG_ARTICLES) expect(metas.some((m) => m.path === `/blog/${a.slug}`)).toBe(true);
  });

  it('gives every page its own title and description, never the home ones', () => {
    for (const m of metas) {
      expect(m.title.length).toBeGreaterThan(10);
      expect(m.description.length).toBeGreaterThan(30);
      expect(m.title).not.toBe(DEFAULT_TITLE);
      expect(m.description).not.toBe(DEFAULT_DESCRIPTION);
    }
    expect(new Set(metas.map((m) => m.title)).size).toBe(metas.length);
    expect(new Set(metas.map((m) => m.path)).size).toBe(metas.length);
  });

  it('keeps the wording the pages set at runtime', () => {
    const privacy = metas.find((m) => m.path === '/privacy-policy')!;
    expect(privacy.title).toBe('Privacy Policy | Shikshaq');
    expect(privacy.heading).toBe('Privacy Policy');
    const article = BLOG_ARTICLES[0];
    const meta = blogArticleMeta(article);
    expect(meta.title).toBe(`${article.title} | Shikshaq`);
    expect(meta.description).toBe(article.description);
  });

  it('uses no em or en dashes in any title or description', () => {
    for (const m of metas) expect(`${m.title} ${m.description}`).not.toMatch(/[–—]/);
  });

  it('strips only the brand suffix from a heading', () => {
    expect(headingFromTitle('About Shikshaq | Free tuition teacher matching in Kolkata')).toBe(
      'About Shikshaq | Free tuition teacher matching in Kolkata',
    );
    expect(headingFromTitle('Terms of Service | Shikshaq')).toBe('Terms of Service');
  });
});
