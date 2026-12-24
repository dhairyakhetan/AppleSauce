const SUFFIX = '-tuition-teachers-in-kolkata';
const BOARD_SLUGS = new Set(['cbse-ncert', 'icse', 'igcse', 'international-board', 'state-board']);

const EXACT: Record<string, string> = {
  '/': 'Index',
  '/all-tuition-teachers-in-kolkata': 'Browse',
  '/past-papers': 'PastPapers',
  '/schools': 'SchoolsPage',
  '/subjects': 'SubjectsPage',
  '/blog': 'Blog',
  '/about': 'About',
  '/contact': 'Contact',
  '/faq': 'FAQ',
  '/join': 'Join',
  '/submit-a-paper': 'SubmitPaper',
  '/recommend-teacher': 'RecommendTeacher',
  '/updates': 'Updates',
  '/privacy-policy': 'PrivacyPolicy',
  '/terms-of-service': 'TermsOfService',
};

/** The page file (under src/pages) a prerendered address opens, or null when it is not in the table. Pure. */
export function pageForRoute(routePath: string): string | null {
  if (EXACT[routePath]) return EXACT[routePath];
  if (/^\/tuition-teachers\/[^/]+$/.test(routePath)) return 'TeacherProfile';
  if (/^\/past-papers\/[^/]+$/.test(routePath)) return 'BankPaper';
  if (/^\/school\/[^/]+$/.test(routePath)) return 'SchoolPage';
  if (/^\/blog\/[^/]+$/.test(routePath)) return 'BlogPost';
  if (routePath.endsWith(SUFFIX)) {
    return BOARD_SLUGS.has(routePath.slice(1, -SUFFIX.length)) ? 'BoardPage' : 'SubjectPage';
  }
  if (/^\/[a-z-]+-tuition-teachers-in-[a-z-]+$/.test(routePath)) return 'LocalityPage';
  return null;
}
