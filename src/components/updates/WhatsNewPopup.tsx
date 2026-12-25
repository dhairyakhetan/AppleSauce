import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { UpdateMockup } from '@/components/updates/UpdateMockup';
import { AREA_TINT } from '@/components/updates/area-tint';
import { useUpdatesViewer } from '@/hooks/useUpdatesViewer';
import { SITE_UPDATES } from '@/content/site-updates';
import { markUpdatesSeen, popupUpdates, readSeenUpdates, AREA_LABEL } from '@/lib/site-updates';
import { cn } from '@/lib/utils';

/* "What's new" for HODs and admins (owner, 30 Nov 2026).

   When an update marked `popup` reaches `main`, an HOD or admin meets it once, as a
   short walk-through: one slide per new feature, each with its drawn mockup, the
   steps and a button straight to it. Closing it, or pressing any button, marks
   those updates seen in this browser; the full story stays on /updates.

   It waits a moment after the page paints and never opens over another automatic
   pop-up: on a staff screen the public announcements are already kept away
   (isFooterlessPath), and the role check is the cached one the menu uses, so this
   costs no extra request. */

export default function WhatsNewPopup() {
  const viewer = useUpdatesViewer();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  const updates = useMemo(
    () => (viewer.isHod ? popupUpdates(SITE_UPDATES, viewer, readSeenUpdates(), new Date()) : []),
    [viewer],
  );
  const slides = useMemo(
    () => updates.flatMap((u) => u.features.map((f) => ({ update: u, feature: f }))),
    [updates],
  );

  useEffect(() => {
    if (slides.length === 0) return;
    const t = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(t);
  }, [slides.length]);

  if (slides.length === 0) return null;

  const close = () => {
    markUpdatesSeen(updates.map((u) => u.id));
    setOpen(false);
  };
  const go = (to: string) => {
    close();
    navigate(to);
  };

  const slide = slides[Math.min(index, slides.length - 1)];
  const last = index >= slides.length - 1;
  const tint = AREA_TINT[slide.update.area];

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto rounded-[28px] p-0 sm:max-w-lg">
        <div className="px-5 pb-5 pt-6 sm:px-6">
          <p className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold', tint.chip)}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {slide.update.area === 'site' ? 'New on Shikshaq' : `New: ${AREA_LABEL[slide.update.area]}`}
          </p>
          <div key={index} className="upd-rise">
            <UpdateMockup mockup={slide.feature.mockup} area={slide.update.area} className="mt-4" />
            <DialogTitle className="mt-4 font-display text-[22px] font-extrabold leading-tight tracking-[-0.04em]">
              {slide.feature.title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[15px] leading-relaxed text-warm-secondary">
              {slide.feature.body}
            </DialogDescription>
            <ol className="mt-3 space-y-1.5">
              {slide.feature.steps.map((s, i) => (
                <li key={i} className="flex gap-2.5 text-[14px] leading-snug text-foreground">
                  <span className={cn('mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', tint.chip)}>{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </div>

          {slides.length > 1 && (
            <div className="mt-5 flex justify-center gap-1.5" aria-label={`${index + 1} of ${slides.length}`}>
              {slides.map((_, i) => (
                <span key={i} aria-hidden className={cn('h-1.5 rounded-full transition-[width]', i === index ? 'w-5 bg-foreground' : 'w-1.5 bg-muted')} />
              ))}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {index > 0 && (
              <button type="button" onClick={() => setIndex((i) => i - 1)} className="inline-flex h-11 items-center gap-1 rounded-full bg-muted px-3 text-[14px] font-semibold text-foreground">
                <ArrowLeft className="h-4 w-4" aria-hidden /> Back
              </button>
            )}
            {slide.feature.cta && (
              <button type="button" onClick={() => go(slide.feature.cta!.to)} className="inline-flex h-11 items-center rounded-full bg-muted px-4 text-[14px] font-semibold text-foreground">
                {slide.feature.cta.label}
              </button>
            )}
            <span className="flex-1" />
            {last ? (
              <>
                <button type="button" onClick={() => go(`/updates#${slide.update.id}`)} className="h-11 rounded-full px-3 text-[14px] font-semibold text-warm-secondary hover:text-foreground">
                  All updates
                </button>
                <button type="button" onClick={close} className="h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background">
                  Got it
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setIndex((i) => i + 1)} className="inline-flex h-11 items-center gap-1 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background">
                Next <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
