import { Link } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';

import { recordPaperTutorLinkClicked } from '@/lib/paper-funnel';

/* A quiet, subject-scoped way from a paper to a teacher, near the top of the
   paper page. The paper is why the visitor came; the teacher is why the site
   exists, and until this link the only road between them was a block at the
   very bottom, after the whole paper.

   Deliberately a low-key pill on the dark ground (same bg-white/10 family as
   the viewer controls), not an orange block: it must never compete with the
   paper or the sign-in button. 44px tall for a thumb. `href` is passed in by
   the page, so it always points where that page's own bottom block points. */
export function PaperTutorLink({
  to,
  subject,
}: {
  /** The page's own teachers route for this subject. */
  to: string;
  /** The subject as the site spells it, e.g. "Maths". */
  subject: string;
}) {
  return (
    <Link
      to={to}
      onClick={() => recordPaperTutorLinkClicked(subject, 'top')}
      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-white/10 px-4 text-[13px] font-semibold text-white/85 transition-colors duration-tap ease-tap hover:bg-white/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel"
    >
      <GraduationCap className="h-4 w-4 flex-none" strokeWidth={2} aria-hidden="true" />
      <span className="min-w-0">Find {/^[aeiou]/i.test(subject) ? 'an' : 'a'} {subject} teacher</span>
    </Link>
  );
}
