import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Moon, Smartphone, Sun, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { THEME_CHOICES, type ThemeChoice } from '@/lib/theme';

const ICON: Record<ThemeChoice, LucideIcon> = { light: Sun, dark: Moon, system: Smartphone };
const SHORT: Record<ThemeChoice, string> = { light: 'Light', dark: 'Dark', system: 'Phone' };

/* next-themes only knows the saved choice after mount; before that the
   control shows "system" selected, which is also the default. */
function useThemeChoice(): [ThemeChoice, (t: ThemeChoice) => void] {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = (mounted && (theme === 'light' || theme === 'dark') ? theme : 'system') as ThemeChoice;
  return [current, setTheme];
}

/**
 * The three-way switch: Light, Dark, Same as my phone.
 * `tone="onDark"` is for the near-black slabs (desktop top bar, footer).
 */
export function ThemeToggle({
  tone = 'default',
  className,
}: {
  tone?: 'default' | 'onDark';
  className?: string;
}) {
  const [current, setTheme] = useThemeChoice();
  const onDark = tone === 'onDark';
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full p-1',
        onDark ? 'bg-white/10' : 'bg-muted',
        className,
      )}
    >
      {THEME_CHOICES.map(({ value, label }) => {
        const Icon = ICON[value];
        const selected = current === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold transition-colors duration-150 active:scale-press-small',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              selected
                ? onDark
                  ? 'bg-white/20 text-white'
                  : 'bg-card text-foreground shadow-button'
                : onDark
                  ? 'text-white/70 hover:text-white'
                  : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{SHORT[value]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Icon-only version for the tight desktop top bar. */
export function ThemeToggleCompact({ className }: { className?: string }) {
  const [current, setTheme] = useThemeChoice();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn('inline-flex items-center gap-0.5 rounded-full bg-white/10 p-1', className)}>
      {THEME_CHOICES.map(({ value, label }) => {
        const Icon = ICON[value];
        const selected = current === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-150 active:scale-press-small',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              selected ? 'bg-white/20 text-white' : 'text-white/60 hover:text-white',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
