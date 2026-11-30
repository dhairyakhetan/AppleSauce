/* Dark mode, phase 1 (30 Nov 2026; PRD "Dark mode for Shikshaq").

   Three choices: light, dark, system (the default, follows the device).
   next-themes keeps the choice in localStorage under THEME_STORAGE_KEY, puts
   the `dark` class on <html>, and follows other tabs. The tiny script in
   index.html reads the same key BEFORE first paint so a dark reload never
   flashes white; it repeats STAFF_PATH_PATTERN and the key by hand, and
   theme.test.ts proves the two copies still agree.

   Staff screens (checker, HOD desk, admin, games) are phase 2: they stay
   light whatever the visitor picked, until each one has been converted. */

export const THEME_STORAGE_KEY = 'shikshaq-theme';

export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_CHOICES: ReadonlyArray<{ value: ThemeChoice; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Same as my phone' },
];

/** Routes that stay light in phase 2. Kept as one regex so index.html can copy it verbatim. */
export const STAFF_PATH_PATTERN = /^\/(checker|hod|admin|games|__sandbox)(\/|$)/;

export function isStaffPath(pathname: string): boolean {
  return STAFF_PATH_PATTERN.test(pathname);
}

/** The browser-bar colour for each theme (the page background). */
export const THEME_COLOR = { light: '#F9F5F1', dark: '#111214' } as const;
