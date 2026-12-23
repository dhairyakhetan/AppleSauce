import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAFF_PATH_PATTERN, THEME_STORAGE_KEY, isLightForcedPath } from './theme';
import {
  darkSubjectDeclarations,
  getSubjectPalette,
  paletteFromKey,
  paletteFromSeed,
  SUBJECT_SEEDS,
} from './subject-palette';

const root = resolve(__dirname, '../..');
const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
const indexCss = readFileSync(resolve(root, 'src/index.css'), 'utf8');

describe('dark mode wiring', () => {
  it('the before-first-paint script reads the same key and staff pattern as the app', () => {
    expect(indexHtml).toContain(`localStorage.getItem('${THEME_STORAGE_KEY}')`);
    expect(indexHtml).toContain(STAFF_PATH_PATTERN.source);
  });

  it('the script runs before any other script in <head>', () => {
    const first = indexHtml.indexOf('<script');
    expect(indexHtml.indexOf(THEME_STORAGE_KEY)).toBeGreaterThan(first);
    expect(indexHtml.indexOf(THEME_STORAGE_KEY)).toBeLessThan(indexHtml.indexOf('<script', first + 1));
  });

  it('keeps staff screens light and public pages themed', () => {
    for (const p of ['/__sandbox']) {
      expect(isLightForcedPath(p)).toBe(true);
    }
    for (const p of ['/', '/past-papers', '/teacher/x', '/checker', '/checker/practice', '/checker/help', '/games', '/games/play', '/hod', '/hod/pipeline', '/admin', '/admin/library/x', '/admin/checker-log/x', '/hodgepodge', '/gamesroom', '/admins']) {
      expect(isLightForcedPath(p)).toBe(false);
    }
  });

  it('defines a dark palette', () => {
    expect(indexCss).toMatch(/\.dark\s*\{[^}]*--background:/);
    expect(indexCss).toMatch(/\.dark\s*\{[^}]*color-scheme:\s*dark/);
  });
});

describe('subject colours in dark mode', () => {
  it('the light theme still renders the exact light hex (variable fallback)', () => {
    const p = getSubjectPalette('Maths');
    const raw = paletteFromSeed(SUBJECT_SEEDS.maths);
    expect(p.tint).toBe(`var(--subject-maths-tint, ${raw.tint})`);
    expect(p.text).toBe(`var(--subject-maths-text, ${raw.text})`);
    expect(p.meta).toBe(`var(--subject-maths-meta, ${raw.meta})`);
    expect(p.solid).toBe(raw.solid);
    expect(paletteFromKey('').tint).toContain('--subject-neutral-tint');
  });

  it('index.css defines every dark subject variable the palette uses', () => {
    for (const line of darkSubjectDeclarations()) expect(indexCss).toContain(line);
  });
});
