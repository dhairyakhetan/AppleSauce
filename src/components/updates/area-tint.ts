import type { UpdateArea } from '@/lib/site-updates';

/** Each area's colours on /updates and in the What's new pop-up, from the site's existing tints. */
export const AREA_TINT: Record<UpdateArea, { panel: string; ink: string; chip: string; accent: string }> = {
  papers: { panel: 'bg-brand-blue-subtle', ink: 'text-brand-blue-deep', chip: 'bg-brand-blue-subtle text-brand-blue-deep', accent: 'bg-brand-blue' },
  checker: { panel: 'bg-mint', ink: 'text-[#24603D]', chip: 'bg-mint text-[#24603D]', accent: 'bg-[#2F7A4D]' },
  hod: { panel: 'bg-brand-subtle', ink: 'text-brand-deep', chip: 'bg-brand-subtle text-brand-deep', accent: 'bg-brand' },
  games: { panel: 'bg-muted', ink: 'text-foreground', chip: 'bg-panel text-background', accent: 'bg-panel' },
  teachers: { panel: 'bg-success-subtle-bg', ink: 'text-success-subtle-text', chip: 'bg-success-subtle-bg text-success-subtle-text', accent: 'bg-[#2F7A4D]' },
  site: { panel: 'bg-muted', ink: 'text-foreground', chip: 'bg-muted text-foreground', accent: 'bg-foreground' },
};
