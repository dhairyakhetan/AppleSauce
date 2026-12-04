/**
 * Title and description for the top-level routes that used to ship no
 * prerendered content: /past-papers, /schools, /faq, /blog and
 * /all-tuition-teachers-in-kolkata.
 *
 * The page components (what the browser sets) and scripts/prerender.ts (what a
 * crawler that does not run JavaScript reads) both import from here, so the two
 * can never disagree. Wording is the pages' own existing copy, moved, not
 * rewritten. The home page's copy lives in src/lib/seo-defaults.ts because it
 * doubles as the restore value for every other route.
 */

export interface RouteMeta {
  title: string;
  description: string;
}

export const ROUTE_META = {
  allTeachers: {
    title: 'All Tuition Teachers in Kolkata | Shikshaq',
    description:
      'Browse all verified tuition teachers in Kolkata. Filter by subject, class, board, area, mode of teaching, and fees. Free to use, connect directly with local teachers.',
  },
  pastPapers: {
    title: 'Free Past Year Question Papers - CBSE, ICSE, ISC | Shikshaq',
    description:
      'Read free past year question papers for CBSE, ICSE, ISC and West Bengal State Board exams. Practice previous year questions (PYQs) by subject, class and school.',
  },
  schools: {
    title: 'Past Papers by School | Shikshaq',
    description:
      'Browse free past papers grouped by the school that set them, ICSE, CBSE and ISC. Open any school to read its papers question by question.',
  },
  faq: {
    title: 'Tuition FAQs for Students and Parents in Kolkata | Shikshaq',
    description:
      'Common questions about finding a tuition teacher in Kolkata on Shikshaq: how matching works, fees, verification, and contacting teachers directly for free.',
  },
  updates: {
    title: "What's new on Shikshaq | Updates",
    description:
      'Every change to Shikshaq, newest first: new features, how to use them, and what we fixed.',
  },
  about: {
    title: 'About Shikshaq | Free tuition teacher matching in Kolkata',
    description:
      'Shikshaq is a free platform connecting Kolkata students with verified tuition teachers directly, with no commission and no middlemen.',
  },
  contact: {
    title: 'Contact Shikshaq | Talk to a real person',
    description:
      'Reach the two people who run Shikshaq directly for teacher search, past papers, or listing yourself. A real person replies, usually the same day.',
  },
  join: {
    title: 'Join as a Tuition Teacher in Kolkata | Shikshaq',
    description:
      'List yourself as a tuition teacher in Kolkata for free. Reach students near you directly. No commission, no middlemen, no platform fees. Apply to join Shikshaq today.',
  },
  more: {
    title: 'Help, Contact and Common Questions | Shikshaq',
    description:
      'Need help finding a tuition teacher in Kolkata? Contact the Shikshaq team on WhatsApp or email, and learn how our free tutor matching works.',
  },
  privacy: {
    title: 'Privacy Policy | Shikshaq',
    description:
      'How Shikshaq collects, uses, and protects your personal data when you search for or list as a tuition teacher in Kolkata.',
  },
  terms: {
    title: 'Terms of Service | Shikshaq',
    description:
      'The terms that govern your use of Shikshaq, the free tutor-student matchmaking platform connecting students with verified tuition teachers in Kolkata.',
  },
  recommendTeacher: {
    title: 'Recommend a Tuition Teacher in Kolkata | Shikshaq',
    description:
      'Know a great tuition teacher in Kolkata? Recommend them to Shikshaq so other students and parents can find them. Free to submit, takes under a minute.',
  },
  submitPaper: {
    title: 'Submit a Past Paper from Your School | Shikshaq',
    description:
      'Upload a question paper from your school so the next batch can revise from it. We check it and credit your school.',
  },
  blog: {
    title: 'The papers, counted | Shikshaq',
  },
} satisfies Record<string, Partial<RouteMeta>>;

/** The blog index description, from the real counted totals. */
export function blogDescription(questions: number, papers: number): string {
  const nf = new Intl.NumberFormat('en-IN');
  return `What ${nf.format(questions)} questions from ${nf.format(papers)} real school papers `
    + 'show about which topics actually carry the marks. Free to read.';
}
