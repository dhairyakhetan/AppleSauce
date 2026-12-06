import { Check } from 'lucide-react';

import type { UpdateArea, UpdateMockup as Mockup } from '@/lib/site-updates';
import { AREA_TINT } from '@/components/updates/area-tint';
import { cn } from '@/lib/utils';

/* The drawn mini-mockups beside each feature on /updates and in the "What's new" pop-up.

   Drawn in code, not screenshots: no picture storage, nothing to re-shoot when a
   screen changes, and they stay sharp at any size. Each kind is a small, honest
   sketch of the screen the feature lives on, with the feature's own words in it.

   Motion (index.css, `upd-*`): rows rise in, ticks land one by one, the editor
   types its line, the button gets a press. All of it sits behind
   prefers-reduced-motion: no-preference, so with reduced motion on the finished
   picture simply shows. Purely decorative: aria-hidden, the feature text beside
   it says the same thing in words. */


function Button({ label, accent }: { label: string; accent: string }) {
  return (
    <span className={cn('upd-press inline-flex h-7 items-center rounded-full px-3 text-[12px] font-semibold', accent)}>
      {label}
    </span>
  );
}

function rise(i: number) {
  return { animationDelay: `${120 + i * 110}ms` };
}

export function UpdateMockup({ mockup, area, className }: { mockup: Mockup; area: UpdateArea; className?: string }) {
  const tint = AREA_TINT[area];
  const lines = mockup.lines.slice(0, 5);

  return (
    <div aria-hidden className={cn('relative overflow-hidden rounded-[20px] p-4', tint.panel, className)}>
      {mockup.kind === 'phone' ? (
        <div className="mx-auto w-[168px] rounded-[26px] bg-panel p-[6px] shadow-sm">
          <div className="overflow-hidden rounded-[20px] bg-card px-3 pb-3 pt-4">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted" />
            <p className={cn('text-[11px] font-bold uppercase tracking-wide', tint.ink)}>{mockup.title}</p>
            <div className="mt-2 space-y-1.5">
              {lines.map((l, i) => (
                <p key={i} className="upd-rise rounded-[8px] bg-muted px-2 py-1.5 text-[11px] leading-snug text-foreground" style={rise(i)}>{l}</p>
              ))}
            </div>
            {mockup.action && <div className="mt-3 flex justify-center"><Button label={mockup.action} accent={cn(tint.accent, tint.accentInk)} /></div>}
          </div>
        </div>
      ) : mockup.kind === 'dialog' ? (
        <div className="relative rounded-[14px] bg-card/60 p-3">
          {/* the dimmed screen behind */}
          <div className="space-y-1.5 opacity-40">
            <div className="h-2 w-3/4 rounded-full bg-foreground/20" />
            <div className="h-2 w-1/2 rounded-full bg-foreground/20" />
            <div className="h-2 w-2/3 rounded-full bg-foreground/20" />
            <div className="h-2 w-1/3 rounded-full bg-foreground/20" />
          </div>
          <div className="upd-pop absolute inset-x-4 top-3 rounded-[14px] bg-card p-3 shadow-lg ring-1 ring-black/5">
            <p className="text-[13px] font-bold text-foreground">{mockup.title}</p>
            <div className="mt-1.5 space-y-1">
              {lines.map((l, i) => <p key={i} className="text-[11px] leading-snug text-warm-secondary">{l}</p>)}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <span className="inline-flex h-7 items-center rounded-full bg-muted px-3 text-[12px] font-semibold text-foreground">Cancel</span>
              {mockup.action && <Button label={mockup.action} accent={cn(tint.accent, tint.accentInk)} />}
            </div>
          </div>
          <div className="h-[118px]" />
        </div>
      ) : mockup.kind === 'game' ? (
        <div className="rounded-[14px] bg-card p-3">
          <p className={cn('text-[11px] font-bold uppercase tracking-wide', tint.ink)}>{mockup.title}</p>
          <div className="mt-2 grid grid-cols-6 gap-1">
            {'REVISEGAMESQUIZPLAYWORDCLUEFILLSTAR'.slice(0, 24).split('').map((ch, i) => (
              <span
                key={i}
                className={cn(
                  'upd-rise flex aspect-square items-center justify-center rounded-[6px] text-[11px] font-bold',
                  i >= 6 && i < 11 ? cn(tint.accent, tint.accentInk) : 'bg-muted text-foreground',
                )}
                style={{ animationDelay: `${60 + i * 25}ms` }}
              >
                {ch}
              </span>
            ))}
          </div>
          <div className="mt-2 space-y-0.5">
            {lines.slice(0, 2).map((l, i) => <p key={i} className="text-[11px] leading-snug text-warm-secondary">{l}</p>)}
          </div>
        </div>
      ) : mockup.kind === 'checklist' ? (
        <div className="rounded-[14px] bg-card p-3">
          <p className="text-[13px] font-bold text-foreground">{mockup.title}</p>
          <ul className="mt-2 space-y-1.5">
            {lines.map((l, i) => (
              <li key={i} className="flex items-center gap-2 text-[12px] text-foreground">
                <span className={cn('upd-tick flex h-4 w-4 shrink-0 items-center justify-center rounded-full', tint.accent, tint.accentInk)} style={{ animationDelay: `${250 + i * 260}ms` }}>
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <span className="leading-snug">{l}</span>
              </li>
            ))}
          </ul>
          {mockup.action && <div className="mt-3 flex justify-end"><Button label={mockup.action} accent={cn(tint.accent, tint.accentInk)} /></div>}
        </div>
      ) : mockup.kind === 'editor' ? (
        <div className="rounded-[14px] bg-card p-3">
          <p className="text-[13px] font-bold text-foreground">{mockup.title}</p>
          <div className="mt-2 rounded-[10px] bg-muted px-2.5 py-2 font-mono text-[11px] leading-relaxed text-foreground">
            {lines[0] && (
              <p className="upd-type overflow-hidden whitespace-nowrap" style={{ ['--upd-ch' as string]: `${lines[0].length}ch` }}>
                {lines[0]}
              </p>
            )}
            {lines.slice(1).map((l, i) => <p key={i} className="text-warm-secondary">{l}</p>)}
          </div>
          {mockup.action && <div className="mt-3 flex justify-end"><Button label={mockup.action} accent={cn(tint.accent, tint.accentInk)} /></div>}
        </div>
      ) : (
        /* list */
        <div className="rounded-[14px] bg-card p-3">
          <p className="text-[13px] font-bold text-foreground">{mockup.title}</p>
          <ul className="mt-2 space-y-1.5">
            {lines.map((l, i) => (
              <li
                key={i}
                className={cn(
                  'upd-rise flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-[12px]',
                  i === 0 ? 'bg-muted font-semibold text-foreground' : 'text-warm-secondary',
                )}
                style={rise(i)}
              >
                <span className="truncate">{l}</span>
                {i === 0 && mockup.action && <Button label={mockup.action} accent={cn(tint.accent, tint.accentInk)} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
