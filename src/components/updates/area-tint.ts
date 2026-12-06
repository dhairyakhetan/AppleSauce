import type { UpdateArea } from '@/lib/site-updates';

/** Each area's colours on /updates and in the What's new pop-up, from the site's existing tints. */
export const AREA_TINT: Record<UpdateArea, { panel: string; ink: string; chip: string; accent: string; accentInk: string }> = {
  papers: { panel: 'bg-brand-blue-subtle', ink: 'text-brand-blue-deep', chip: 'bg-brand-blue-subtle text-brand-blue-deep', accent: 'bg-brand-blue', accentInk: 'text-white' },
  checker: { panel: 'bg-mint', ink: 'text-[#24603D] dark:text-[#9FD8B5]', chip: 'bg-mint text-[#24603D] dark:text-[#9FD8B5]', accent: 'bg-[#2F7A4D]', accentInk: 'text-white' },
  hod: { panel: 'bg-brand-subtle', ink: 'text-brand-deep', chip: 'bg-brand-subtle text-brand-deep', accent: 'bg-brand', accentInk: 'text-brand-foreground' },
  games: { panel: 'bg-muted', ink: 'text-foreground', chip: 'bg-panel text-background', accent: 'bg-panel', accentInk: 'text-background' },
  teachers: { panel: 'bg-success-subtle-bg', ink: 'text-success-subtle-text', chip: 'bg-success-subtle-bg text-success-subtle-text', accent: 'bg-[#2F7A4D]', accentInk: 'text-white' },
  site: { panel: 'bg-muted', ink: 'text-foreground', chip: 'bg-muted text-foreground', accent: 'bg-foreground', accentInk: 'text-background' },
};
