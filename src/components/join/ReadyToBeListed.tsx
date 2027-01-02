import { Link } from 'react-router-dom';

import { BentoPanel } from '@/components/layout/PageContainer';

/** The teacher's own next step, above the "find a teacher" tool that ends /join and /recommend-teacher (2 Jan 2027).
 *  The tool stays below it for parents. */
export function ReadyToBeListed() {
  return (
    <BentoPanel fill="brandTint" className="p-[22px]" data-testid="ready-to-be-listed">
      <h2 className="font-display text-[24px] font-extrabold leading-[1.1] tracking-[-0.04em] text-foreground">Ready to be listed?</h2>
      <p className="mt-2 max-w-xl text-[15px] leading-[1.6] text-warm-secondary">
        Five short steps. You can stop and come back. Listing is free, and we never take a cut of your fee.
      </p>
      <Link
        to="/join/apply"
        className="mt-4 flex h-[54px] items-center justify-center rounded-full bg-panel text-[15px] font-extrabold text-background transition-transform duration-tap hover:-translate-y-0.5 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:max-w-sm"
      >
        Apply to be listed
      </Link>
    </BentoPanel>
  );
}
