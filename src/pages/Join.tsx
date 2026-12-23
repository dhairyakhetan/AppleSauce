import { Link } from 'react-router-dom';
import { usePageMeta } from '@/hooks/usePageMeta';
import { ROUTE_META } from '@/content/route-meta';
import { setAuthIntent } from '@/lib/auth-intent';
import { IndianRupee, MessageCircle, Heart, ShieldCheck, type LucideIcon } from 'lucide-react';
import { BentoStack, BentoPanel } from '@/components/layout/PageContainer';
import { AnnotatedHighlight } from '@/components/marketing/annotated-statement';
import { EyesPanel } from '@/components/home/EyesPanel';
import { useSentenceBuilder } from '@/hooks/useSentenceBuilder';
import { useChromeConfig } from '@/components/layout/AppShell';

// Handoff JN-003: titles/bodies below are unchanged from the pre-redesign
// array — only card tint, icon-tile fill and type scale changed.
// D1.14: the mint/purple tints and their icon-tile fills were un-tokenized
// literal hex (`bg-[#34B268]` etc). This stream doesn't own index.css/
// tailwind.config, so the token layer lives as local custom properties
// (declared once, just below) instead — same intent as `--mint` etc, scoped
// to this page rather than added to the shared sheet.
const BENEFITS: { title: string; body: string; icon: LucideIcon; cardTint: string; titleInk: string; bodyInk: string; iconTile: string }[] = [
  {
    title: 'No commission fees',
    body: 'Fees are agreed between you and the family. We never sit in the middle of a payment.',
    icon: IndianRupee,
    cardTint: 'bg-brand-subtle',
    titleInk: 'text-brand-deep',
    bodyInk: 'text-warm-prose',
    iconTile: 'bg-brand',
  },
  {
    title: 'Direct student contact',
    body: 'Enquiries reach you on WhatsApp. No lead credits, no bidding for students.',
    icon: MessageCircle,
    cardTint: 'bg-mint',
    titleInk: 'text-[#24603D] dark:text-[#9FD8B5]',
    bodyInk: 'text-[#3E6F53] dark:text-[#B3CDBD]',
    iconTile: 'bg-[var(--join-role-mint-icon)]',
  },
  {
    title: 'Empathy',
    body: 'We were students in this city. The platform is built for how tuition actually works in Kolkata.',
    icon: Heart,
    cardTint: 'bg-brand-blue-subtle',
    titleInk: 'text-brand-blue-deep',
    bodyInk: 'text-warm-prose',
    iconTile: 'bg-brand-blue',
  },
  {
    title: 'Values',
    body: 'Real reviews from real students, and no paid placement in results. Ever.',
    icon: ShieldCheck,
    cardTint: 'bg-[var(--join-role-purple-tint)]',
    titleInk: 'text-[#4C2460] dark:text-[#DCC2EE]',
    bodyInk: 'text-[#5F3E6F] dark:text-[#C9B5D6]',
    iconTile: 'bg-[var(--join-role-purple-icon)]',
  },
];

export default function Join() {
  usePageMeta(ROUTE_META.join.title, ROUTE_META.join.description);

  // Handoff JN-001: this route renders its own eyes panel, replacing
  // AppShell's default pre-footer.
  useChromeConfig({ preFooter: 'none' });
  const {
    builderMode, setBuilderMode, slots: builderSlots, onSlotChange: handleSlotChange, onSubmit: handleBuilderSubmit,
  } = useSentenceBuilder();

  return (
    <div className="join-page min-h-screen bg-background">
      {/* D1.14 — local token layer for this page's two literal-hex role-card
          fills (mint and purple). Not added to index.css/tailwind.config
          (owned by another stream); scoped to `.join-page` so it can't leak
          onto any other route. */}
      <style>{`
        .join-page {
          --join-role-mint-icon: #34B268;
          --join-role-purple-tint: #F0E4F6;
          --join-role-purple-icon: #9F53C6;
        }
        /* Dark: a deep plum wash, like the mint card's dark tint, so the pale text above reads. */
        .dark .join-page {
          --join-role-purple-tint: #261C2D;
          --join-role-purple-icon: #8C45B3;
        }
      `}</style>
      <main>
        <BentoStack>
          {/* Handoff JN-002: pitch panel. */}
          <BentoPanel fill="card" edge="top" className="px-[22px] pt-[14px] pb-[26px]">
            <h1 className="mt-5 text-balance font-display text-[clamp(32px,9.6vw,38px)] font-normal leading-[.98] tracking-[-0.04em] text-foreground lg:text-[44px] lg:leading-[1.02] lg:tracking-[-0.04em]">
              Teach on Shikshaq.{' '}
              <AnnotatedHighlight tone="block-brand" weight={800} tilt={-1.5}>
                {/* One line at every width: broken in two, the orange block read as a mistake. */}
                <span className="whitespace-nowrap">Keep every rupee.</span>
              </AnnotatedHighlight>
            </h1>
            <p className="mt-4 text-[16px] leading-[1.6] text-warm-secondary">
              We list local tuition teachers, students contact you directly on WhatsApp, and we take nothing from what you charge. There is no listing fee either.
            </p>
            {/* Handoff D-007 (JN-002): flatten at lg. D10.2: tabular-nums on
                the "~3" so this stat never shifts width against its neighbours. */}
            <div className="mt-3.5 inline-flex h-8 -rotate-2 items-center gap-2 rounded-full bg-card px-[13px] text-[13px] font-bold tabular-nums text-foreground shadow-border motion-reduce:rotate-0 lg:rotate-0">
              <span className="h-[7px] w-[7px] flex-none rounded-full bg-brand" />
              Reviewed in ~3 working days
            </div>
            <Link
              to="/join/apply"
              /* Handoff AU-004a: variant G. /join/apply does not ask for sign-in
                 today (the form takes an email and sends the application). The
                 intent is recorded as the visitor sets off, so if a sign-in is
                 ever put in front of it the sign-in page already knows why. */
              onClick={() => setAuthIntent({ kind: 'teacher' })}
              className="mt-[22px] flex h-[54px] items-center justify-center rounded-full bg-panel text-[15px] font-extrabold text-background transition-transform duration-tap hover:-translate-y-0.5 active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Apply to be listed
            </Link>
          </BentoPanel>

          {/* Handoff JN-003: benefits panel. */}
          <BentoPanel fill="card" className="p-[22px]">
            <h2 className="sr-only">Why teach on Shikshaq</h2>
            {/* lg:grid-cols-4: same fix as About's stat tiles — unconditional
                grid-cols-2 gave these four short benefit cards a stretched
                ~595px-wide cell on a real desktop panel. One row at lg. */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {BENEFITS.map((b) => {
                const Icon = b.icon;
                return (
                  <div key={b.title} className={`rounded-[20px] p-4 ${b.cardTint}`}>
                    <div className={`flex h-[34px] w-[34px] items-center justify-center rounded-[12px] ${b.iconTile}`}>
                      <Icon className="h-[17px] w-[17px] text-white" strokeWidth={2} aria-hidden="true" />
                    </div>
                    <h3 className={`mt-3 text-[17px] font-extrabold tracking-[-0.03em] ${b.titleInk}`}>{b.title}</h3>
                    <p className={`mt-1 text-[14px] leading-[1.5] ${b.bodyInk}`}>{b.body}</p>
                  </div>
                );
              })}
            </div>
          </BentoPanel>

          {/* Shared tail. */}
          <EyesPanel
            mode={builderMode}
            onModeChange={setBuilderMode}
            heading={(
              <>
                Still deciding? <span className="font-extrabold">We&rsquo;re watching out for you.</span>
              </>
            )}
            subline="Fill in the blanks and we'll take you straight there."
            slots={builderSlots}
            onSlotChange={handleSlotChange}
            onSubmit={handleBuilderSubmit}
          />
        </BentoStack>
      </main>
    </div>
  );
}
