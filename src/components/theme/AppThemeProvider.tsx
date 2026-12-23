import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ThemeProvider, useTheme } from 'next-themes';
import { THEME_COLOR, THEME_STORAGE_KEY, isLightForcedPath } from '@/lib/theme';

/* The browser bar (the theme-color meta tags in index.html) follows the theme
   the page actually shows, so a visitor who picks Dark on a light phone does
   not get a cream bar over a dark page. */
function ThemeColorSync() {
  const { resolvedTheme: chosen, forcedTheme } = useTheme();
  /* On a staff route the page is forced light whatever was chosen. */
  const resolvedTheme = forcedTheme ?? chosen;
  useEffect(() => {
    const colour = resolvedTheme === 'dark' ? THEME_COLOR.dark : THEME_COLOR.light;
    document
      .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      .forEach((meta) => meta.setAttribute('content', colour));
  }, [resolvedTheme]);
  /* Printing is always dark ink on white paper (PRD edge case): the dark class
     comes off for the print and goes back after. Locked papers stay
     unprintable through the existing @media print rules in index.css. */
  useEffect(() => {
    const before = () => document.documentElement.classList.remove('dark');
    const after = () => {
      if (resolvedTheme === 'dark') document.documentElement.classList.add('dark');
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [resolvedTheme]);
  return null;
}

/** Inside the Router: staff routes are forced light (phase 2 converts them). */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      enableColorScheme
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
      forcedTheme={isLightForcedPath(pathname) ? 'light' : undefined}
    >
      <ThemeColorSync />
      {children}
    </ThemeProvider>
  );
}
