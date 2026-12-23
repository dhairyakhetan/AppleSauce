import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, MapPin, Wrench } from 'lucide-react';

import { BentoPanel, BentoStack } from '@/components/layout/PageContainer';
import { NumberedHeading } from '@/components/ui/numbered-heading';
import { UpdateMockup } from '@/components/updates/UpdateMockup';
import { AREA_TINT } from '@/components/updates/area-tint';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useUpdatesViewer } from '@/hooks/useUpdatesViewer';
import { ROUTE_META } from '@/content/route-meta';
import { SITE_UPDATES } from '@/content/site-updates';
import {
  AREA_LABEL, formatUpdateDate, visibleUpdates,
  type SiteUpdate, type UpdateArea, type UpdateFeature,
} from '@/lib/site-updates';
import { UPDATES_AREA_PARAM, areaFromParam, withAreaParam } from '@/lib/updates-area-param';
import { cn } from '@/lib/utils';

/* /updates: what changed on Shikshaq, newest first (owner, 30 Nov 2026).

   One card per pull request that reached `main`. Each new feature gets a drawn
   mini-mockup, what it is, how to use it, where it lives and a button there; each
   card ends with a plain list of what was fixed. Entries about staff screens show
   only to the staff team (display only, see src/lib/site-updates.ts). Content:
   src/content/site-updates.ts, one entry added with every pull request. */

const PAGE_SIZE = 8;

function FeatureBlock({ feature, area, flip }: { feature: UpdateFeature; area: UpdateArea; flip: boolean }) {
  const tint = AREA_TINT[area];
  return (
    <div className="grid items-center gap-4 md:grid-cols-2 md:gap-6">
      <UpdateMockup mockup={feature.mockup} area={area} className={cn(flip && 'md:order-2')} />
      <div>
        <h3 className="font-display text-[19px] font-extrabold tracking-[-0.03em] text-foreground">{feature.title}</h3>
        <p className="mt-1 text-[15px] leading-relaxed text-warm-secondary">{feature.body}</p>
        <ol className="mt-3 space-y-1.5">
          {feature.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-[14px] leading-snug text-foreground">
              <span className={cn('mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', tint.chip)}>
                {i + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 flex items-start gap-1.5 text-[13px] text-warm-secondary">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{feature.where}</span>
        </p>
        {feature.cta && (
          <Link
            to={feature.cta.to}
            className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-[14px] font-semibold text-background transition-transform active:scale-press"
          >
            {feature.cta.label}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}

function UpdateCard({ update }: { update: SiteUpdate }) {
  const tint = AREA_TINT[update.area];
  return (
    <BentoPanel fill="card" id={update.id} className="scroll-mt-24 px-[22px] py-[22px] md:px-8 md:py-7">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className={cn('rounded-full px-2.5 py-0.5 font-semibold', tint.chip)}>{AREA_LABEL[update.area]}</span>
        <time dateTime={update.date} className="text-warm-secondary">{formatUpdateDate(update.date)}</time>
        {update.audience !== 'everyone' && (
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-warm-secondary">
            {update.audience === 'hod' ? 'For HODs and admins' : 'For the team'}
          </span>
        )}
      </div>
      <h2 className="mt-2 font-display text-[24px] font-extrabold leading-tight tracking-[-0.04em] text-foreground md:text-[28px]">
        {update.title}
      </h2>
      <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-warm-secondary">{update.summary}</p>

      {update.features.length > 0 && (
        <div className="mt-6 space-y-8">
          {update.features.map((f, i) => (
            <FeatureBlock key={f.title} feature={f} area={update.area} flip={i % 2 === 1} />
          ))}
        </div>
      )}

      {update.fixes.length > 0 && (
        <details className="group mt-6 rounded-[16px] bg-muted px-4 py-3" open={update.features.length === 0}>
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
            <Wrench className="h-4 w-4 text-warm-secondary" aria-hidden />
            What we fixed ({update.fixes.length})
            <ChevronDown className="ml-auto h-4 w-4 text-warm-secondary transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="mt-2 space-y-1.5 pb-1">
            {update.fixes.map((fix, i) => (
              <li key={i} className="flex gap-2 text-[14px] leading-snug text-foreground">
                <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-warm-secondary" />
                <span>{fix}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </BentoPanel>
  );
}

export default function UpdatesPage() {
  usePageMeta(ROUTE_META.updates.title, ROUTE_META.updates.description);
  const viewer = useUpdatesViewer();
  const all = useMemo(() => visibleUpdates(SITE_UPDATES, viewer), [viewer]);
  const areas = useMemo(() => [...new Set(all.map((u) => u.area))], [all]);
  const [searchParams, setSearchParams] = useSearchParams();
  const area: UpdateArea | 'all' = areaFromParam(searchParams.get(UPDATES_AREA_PARAM), areas);
  const [shown, setShown] = useState(PAGE_SIZE);

  const list = area === 'all' ? all : all.filter((u) => u.area === area);
  const page = list.slice(0, shown);

  return (
    <main>
      <BentoStack>
        <BentoPanel fill="card" edge="top" className="px-[22px] pb-[22px] pt-[14px]">
          <NumberedHeading
            as="h1"
            line1="What's new"
            ordinal="01"
            line2="on Shikshaq"
            support="Every change to the site, newest first: what it does, how to use it, and what we fixed."
          />
          {viewer.isTeam && (
            <p className="mt-3 text-[13px] text-warm-secondary">You are signed in as part of the team, so updates to the staff screens show here too.</p>
          )}
          {areas.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show updates about">
              {(['all', ...areas] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={area === a}
                  onClick={() => { setSearchParams(withAreaParam(searchParams, a), { replace: true }); setShown(PAGE_SIZE); }}
                  className={cn(
                    'h-9 rounded-full px-4 text-[14px] font-semibold transition-colors',
                    area === a ? 'bg-foreground text-background' : 'bg-muted text-foreground hover:bg-muted/70',
                  )}
                >
                  {a === 'all' ? 'All' : AREA_LABEL[a]}
                </button>
              ))}
            </div>
          )}
        </BentoPanel>

        {page.map((u) => <UpdateCard key={u.id} update={u} />)}

        {page.length === 0 && (
          <BentoPanel fill="muted" className="px-[22px] py-8 text-center text-[15px] text-warm-secondary">
            Nothing here yet.
          </BentoPanel>
        )}

        {list.length > shown && (
          <BentoPanel fill="muted" className="flex justify-center px-[22px] py-5">
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE_SIZE)}
              className="h-10 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background"
            >
              Show older updates
            </button>
          </BentoPanel>
        )}
      </BentoStack>
    </main>
  );
}
