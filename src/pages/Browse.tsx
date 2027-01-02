import { useEffect, useState, useMemo, useCallback, useRef, Fragment, type CSSProperties } from 'react';
import { useSearchParams, Link, useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useRequireRole } from '@/hooks/use-require-role';
import { SearchControl } from '@/components/SearchControl';
import { recordSignal } from '@/lib/intent/signals';
import { useIntent } from '@/lib/intent-context';
import { suggestedFilterChips, type SuggestedFilterChip } from '@/lib/intent/copy';
import { TeacherCard } from '@/components/TeacherCard';
import { useChromeConfig } from '@/components/layout/AppShell';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { useSiteCounts } from '@/hooks/useSiteCounts';
import { FilterChips, type FilterChipItem } from '@/components/FilterChips';
import { type FilterState } from '@/components/FilterPanel';
import { FilterSheet, FilterRail, activeFilterCount } from '@/components/browse/FilterGroups';
import { SlidersHorizontal, ArrowLeft } from 'lucide-react';
import { Chip, chipVariants } from '@/components/ui/chip';
import { Button } from '@/components/ui/button';
import { IconDisc } from '@/components/ui/icon-disc';
import { PullToRefresh } from '@/components/devices/PullToRefresh';
import { ScrollRail } from '@/components/ui/scroll-rail';
import { PAST_PAPERS_PATH } from '@/lib/nav-config';
import { bankSubjectMatches, bankSubjectToSite } from '@/lib/subject-vocabulary';
import { rawSchoolsFor } from '@/lib/school-display';
import { InlinePapersNudge } from '@/components/browse/InlinePapersNudge';
import { cn } from '@/lib/utils';
import { BentoStack, BentoPanel } from '@/components/layout/PageContainer';
import { ListLoading, ListEmpty, ListOverFiltered, ListError, ListEnd } from '@/components/ui/list-states';
import { useUpvotes } from '@/lib/upvotes-context';
import { RegionNotice } from '@/components/RegionNotice';
import { extractNameFromQuery } from '@/utils/searchKeywordExtractor';
import { searchByName, searchByNameWithScores, teachersNamed } from '@/utils/searchByName';
import { filterShikshaqRecords } from '@/lib/teacher-facet-match';
import { firstMatchingToken, tokenizeFacetField, subjectFilterSynonyms } from '@/lib/teacher-badge-match';
import { BROWSE_COLUMNS, forgetBrowseList, loadBrowseList } from '@/lib/browse-list';
import { getCache, setCache, CACHE_TTL, getShikshaqmineChunkCacheKey } from '@/utils/cache';
import { getSubjectPalette } from '@/lib/subject-palette';
import { deriveExperienceYears } from '@/lib/experience-years';
import { fetchShikshaqmineChunked } from '@/lib/teachers';
import { PaperSheetCard, type PaperSheetCardPaper } from '@/components/papers/paper-sheet-card';
import { loadPaperIndex, hasYear } from '@/lib/question-bank';
import { bankClassMatches, convertClassesToRoman } from '@/utils/romanNumerals';
import { SUBJECT_PATH_TO_FILTER } from '@/utils/subjectMapping';
import { formatFeeRange } from '@/lib/fee-range';
import { SEOHead } from '@/components/SEOHead';
import { FAQSchema } from '@/components/FAQSchema';
import { SEOContentBlock } from '@/components/seo/SEOContentBlock';
import { LOCALITY_PAGES } from '@/content/locality-pages.generated';
import { ROUTE_META } from '@/content/route-meta';
import { DEFAULT_TITLE, DEFAULT_DESCRIPTION } from '@/lib/seo-defaults';
import type { SubjectContent } from '@/content/subject-seo';
import { generateSubjectPageSchemas, generateBoardPageSchemas, generateBrowsePageSchemas } from '@/utils/structuredDataGenerators';
import { injectSchemas } from '@/utils/injectSchemas';
import { reportLoadError } from '@/lib/load-error';
import { applyServerPrefilters } from '@/lib/teacher-prefilter';
import {
  EMPTY_FILTERS,
  anyFilterOn,
  filtersEqual,
  filtersToParams,
  leftoverQueryText,
  mergeTextAndPicked,
  parseFilterParams,
  picksBeyondText,
  resolveTeacherRequest,
  extractTextFilters,
  textHasFilters,
} from '@/lib/browse-filters';
import { filterSubmittedPapers, subjectPromoCounts } from '@/lib/browse-papers';
import { examMatches } from '@/lib/exam-groups';
import { loadSubmittedPapersOrNone } from '@/lib/submitted-papers';
import { loadApprovedReviewCount } from '@/lib/approved-review-count';
import { createTtlCache } from '@/lib/ttl-cache';


interface Teacher {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  location: string | null;
  subjects: { name: string; slug: string } | null;
  subjects_from_shikshaq?: string | null;
  classes_taught?: string | null;
  mode_of_teaching?: string | null;
  is_featured?: boolean | null;
}

interface Subject {
  id: string;
  name: string;
  slug: string;
}

interface BrowseProps {
  /**
   * Whether Browse owns the page title/description. SubjectPage and BoardPage
   * render Browse as a child, and this component mounts *after* their effects
   * have run — so without this flag it overwrites their keyword-targeted SEO
   * tags with the generic "All Tuition Teachers" copy.
   */
  manageSeo?: boolean;
  /**
   * Set by SubjectPage/BoardPage so the ~35 SEO landing routes get the
   * templated, subject/board-coloured first fold (VISUAL_DIRECTION.md §9a:
   * "one templated fold, subject-coloured... so all 35 feel bespoke but are
   * built and maintained once"). `label` is the human-readable subject/board
   * name (e.g. "Maths", "ICSE") used to drive both the palette lookup and
   * the headline copy. Omitted on the generic /all-tuition-teachers-in-kolkata
   * route.
   */
  pageContext?: { kind: 'subject' | 'board'; label: string };
  /**
   * Phase 13 (C-040/C-041): title/description + the SUBJECT_CONTENT /
   * BOARD_CONTENT entry (src/content/subject-seo.ts) for the ~35 SEO routes.
   * Lives here rather than in SubjectPage/BoardPage because the real teacher
   * count (for CollectionPage/Service JSON-LD, never hardcoded) only exists
   * once Browse's own fetch has run.
   */
  seo?: { title: string; description: string; content?: SubjectContent };
  /**
   * Set by LocalityPage for /maths-tuition-teachers-in-salt-lake style routes.
   * The page is a subject page narrowed to one area, so it still passes a
   * 'subject' pageContext; this only changes the heading to name the area and
   * points the "by area" links back at the parent subject page.
   */
  locality?: { area: string; subjectPath: string };
}

// filterShikshaqRecords now lives in src/lib/teacher-facet-match.ts (imported
// above), shared with the search overlay's live "Teachers N" preview count so
// both are computed by the same function rather than two hand-kept copies.

// Columns filterShikshaqRecords() and the enrichment step actually read (verified by
// grepping every `record.X` / `record["X"]` access in this file). `is_paused` is a live
// column (migration 20260816160605) added separately per-query with a fail-soft retry
// (see runShikshaqQuery/runChunk below); on the current schema that retry never fires,
// and it stays as protection against a future schema change rather than a live one.
/* No "Link" in this list, and it must never come back.
   It was here until now, and because PostgREST fails the WHOLE request when a
   named column is forbidden rather than omitting it, this query returned 401
   "permission denied for table Shikshaqmine" for every signed-out visitor --
   on the main teacher browsing page. Every card lost its subjects, classes,
   boards, area, fees, mode of teaching and experience at once, which reads as
   "these teachers have no details" rather than as a failure.
   Nothing needed it: TeacherCard accepts a whatsappLink prop but has not
   rendered a WhatsApp CTA since contact moved behind the profile's sign-in
   gate. The number is resolved there, through teacher_whatsapp_link(). */
const SHIKSHAQ_COLUMNS =
  'Slug, Subjects, "Classes Taught for Backend", "Classes Taught", "School Boards Catered", "Class Size (Group/ Solo)", Area, "Mode of Teaching", "Place of Teaching", "Min Fees", "Max Fees", "Sir/Ma\'am?", "Years they started teaching"';

// The `.or()` strings for the server prefilter live in lib/teacher-prefilter.ts (pure, tested).

/* Every Shikshaqmine row, unfiltered — the pool the "Without {filter} · {n}"
   options are counted against.

   Those options were measured against lastQueryRef's candidates, which is what
   applyServerPrefilters had already returned: rows that survived subject, class,
   board, area, size, mode, place AND fees. Dropping one filter from a set the
   same filter had already emptied could only ever count 0, so the pills never
   rendered once and every over-filtered search offered "clear everything" or
   nothing. Measured against the live data: Maths alone matches 59 teachers,
   yet a Maths+IB+Class 1+Howrah search showed no "Without Howrah · 59" pill.

   Fetching the whole table is affordable HERE and nowhere else: 147 rows /
   497 kB, one request, issued only when the empty state actually renders, and
   cached for the session. Counting it with filterShikshaqRecords — the very
   predicate the results themselves ran through — is what keeps the number
   honest; a SQL re-implementation of that predicate could drift from it and
   promise a count the page then fails to show.

   Safe because Shikshaqmine maps 1:1 onto teachers_list (147/147, none paused,
   none without a listing), so a row counted here is a card that will render.
   If that stops being true, this count becomes an over-estimate. */
let relaxPoolCache: Promise<any[]> | null = null;

function loadRelaxPool(): Promise<any[]> {
  if (!relaxPoolCache) {
    relaxPoolCache = Promise.resolve(
      supabase.from('Shikshaqmine').select(SHIKSHAQ_COLUMNS + ', is_paused') as any,
    )
      .then(({ data, error }: any) => {
        if (error) throw new Error(error.message);
        // Paused listings are never rendered on Browse, so they are not counted
        // here either. Without this the filter sheet said 148 while the list said
        // 147 (see lib/listed-teachers.ts).
        return ((data as any[]) ?? []).filter((r) => !r.is_paused);
      })
      .catch((err: unknown) => {
        relaxPoolCache = null; // let the next empty state try again
        throw err;
      });
  }
  return relaxPoolCache;
}

/* How long Browse keeps teacher data it has already read: the full list (in the
   browser's storage, so a new tab or a reload can use it) and what each filter
   combination returned (in memory). Five minutes, not the thirty the shared
   cache defaults to: a teacher added, paused or edited shows up quickly. */
const BROWSE_CACHE_MS = 5 * 60 * 1000;

/** What a filter combination returned: the candidate rows and the teachers behind them. */
interface PrefilterHit {
  candidateRecords: any[];
  teachersData: any[];
  truncated: boolean;
}
const prefilterCache = createTtlCache<PrefilterHit>(BROWSE_CACHE_MS, 20);
const prefiltersOnTheirWay = new Map<string, Promise<PrefilterHit>>();
const SHIKSHAQ_PREFILTER_LIMIT = 1500;

/** The teachers for a set of filters. Asks Shikshaqmine FIRST, with a broad filter the database applies
 *  (applyServerPrefilters), so a filter change never reads every teacher's details. The cards of the teachers that
 *  survive come from the kept list of all teachers, asked for at the same moment: one wait instead of two. A teacher
 *  that list does not have (listed in the last few minutes, or the list did not load) is asked for by name. */
async function readFiltered(filters: FilterState): Promise<PrefilterHit> {
  const everyTeacher = loadBrowseList().then((list) => list.rows).catch(() => [] as any[]);
  const ask = (withPaused: boolean) =>
    applyServerPrefilters(
      supabase.from('Shikshaqmine').select(SHIKSHAQ_COLUMNS + (withPaused ? ', is_paused' : '')) as any,
      filters,
    ).limit(SHIKSHAQ_PREFILTER_LIMIT);

  let res = await ask(true);
  if (res.error) {
    // is_paused may not exist in this environment: fail soft and retry without it rather than losing the whole
    // filtered result set over one column.
    if (import.meta.env.DEV) {
      console.warn('Shikshaqmine prefilter (with is_paused) failed, retrying without it:', res.error.message);
    }
    res = await ask(false);
  }
  if (res.error) throw res.error; // shown as "could not load", never as "no teachers"
  const candidateRecords: any[] = res.data || [];

  // The database filter is deliberately over-inclusive (plain substring ILIKE): the real predicate restores exact
  // token-boundary semantics before this reaches the UI or EmptyResults.
  const slugs = [
    ...new Set(
      filterShikshaqRecords(candidateRecords, filters)
        .filter((r: any) => r.Slug && !r.is_paused)
        .map((r: any) => r.Slug as string),
    ),
  ];
  const kept = new Map<string, any>((await everyTeacher).map((t) => [t.slug, t]));
  const missing = slugs.filter((slug) => !kept.has(slug));
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 200) chunks.push(missing.slice(i, i + 200));
  const results = await Promise.all(
    chunks.map((chunk) => supabase.from('teachers_list').select(BROWSE_COLUMNS).in('slug', chunk)),
  );
  const failedChunk = results.find((r) => r.error);
  if (failedChunk?.error) throw failedChunk.error;

  return {
    candidateRecords,
    teachersData: [
      ...slugs.flatMap((slug) => kept.get(slug) ?? []),
      ...results.flatMap((r) => (r.data as any[]) || []),
    ],
    truncated: candidateRecords.length >= SHIKSHAQ_PREFILTER_LIMIT,
  };
}

/** Asked again for the same filters within a few minutes (a filter tapped on, off and on again): answered from memory.
 *  Asked while the same question is on its way: waits for that one. Pull to refresh empties the memory. */
function loadFiltered(key: string, filters: FilterState): Promise<PrefilterHit> {
  const hit = prefilterCache.get(key);
  if (hit) return Promise.resolve(hit);
  let asked = prefiltersOnTheirWay.get(key);
  if (!asked) {
    asked = readFiltered(filters)
      .then((found) => {
        prefilterCache.set(key, found);
        return found;
      })
      .finally(() => prefiltersOnTheirWay.delete(key));
    prefiltersOnTheirWay.set(key, asked);
  }
  return asked;
}

/** The teachers this address opens with, asked for just before the page is drawn (lib/first-page.ts). */
// eslint-disable-next-line react-refresh/only-export-components
export function firstReads(search: string): void {
  const req = resolveTeacherRequest(new URLSearchParams(search), []);
  if (req.waitingForSubjects) return;
  const asked = req.hasEffective && !req.isNameSearch ? loadFiltered(req.key, req.effective) : loadBrowseList();
  asked.catch(() => {}); // the page asks again, and says so if it fails
}

/**
 * Applies the active sort to the FULL result set (never just the visible page), so
 * "Load more" batches stay in the same order as what's already on screen. Pure function
 * so the sort control can re-order via cached data (see lastEnrichedRef) without a
 * network round trip when only the sort — not the filters/search — changed.
 */
function applySortOrder(list: any[], sortParam: string, upvoteMap: Map<string, number>): any[] {
  // A teacher asked for by name comes first, whatever the order below them.
  const sorted = sortList(list, sortParam, upvoteMap);
  return [...sorted.filter((t) => t._named), ...sorted.filter((t) => !t._named)];
}

function sortList(list: any[], sortParam: string, upvoteMap: Map<string, number>): any[] {
  if (sortParam === 'name') {
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (sortParam === 'experience') {
    return [...list].sort((a, b) => {
      const expA = deriveExperienceYears(a._yearStarted) ?? -Infinity;
      const expB = deriveExperienceYears(b._yearStarted) ?? -Infinity;
      return expB - expA || a.name.localeCompare(b.name);
    });
  }
  if (sortParam === 'fees') {
    return [...list].sort((a, b) => {
      const feeA = a._minFees ?? Infinity;
      const feeB = b._minFees ?? Infinity;
      return feeA - feeB || a.name.localeCompare(b.name);
    });
  }
  // 'upvotes' (default)
  return [...list].sort((a, b) => {
    const diff = (upvoteMap.get(b.id) || 0) - (upvoteMap.get(a.id) || 0);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
}

export default function Browse({ manageSeo = true, pageContext, seo, locality }: BrowseProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSubject, setSelectedSubject] = useState(searchParams.get('subject') || '');
  const [selectedClass, setSelectedClass] = useState(searchParams.get('class') || '');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  /* R4G3: FilterSheet's `open` is driven from here rather than a Radix
     SheetTrigger, so Radix has no trigger of its own to return focus to on
     close -- Escape (and the sheet's own X / "Show N teachers") left focus on
     `<body>`. Passed to FilterSheet as `restoreFocusRef`. */
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  // Error state (list-states.tsx "Error" — design.md §3 state coverage).
  // Retrying just bumps this counter, which the fetch effect below depends on.
  const [fetchError, setFetchError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const location = useLocation();
  const returnToBrowseUrl = location.pathname + location.search;

  // The shared guard. This page used to carry its own copy, which had missed the
  // "could not read the account" fix and sent a teacher on a bad connection to the role picker.
  useRequireRole();
  
  // Initialize filters from URL params
  /* Upvote counts come from UpvotesProvider, which already fetches the whole
     teacher_upvote_stats view once and caches it. This page used to refetch the
     same view on every mount with `.in('teacher_id', [147 ids])` — a ~7KB URL
     that tripped a CORS preflight, so a warm navigation back to Browse paid an
     OPTIONS plus a GET for data the app was already holding. */
  const { upvoteCounts, countsFailed } = useUpvotes() as { upvoteCounts: Map<string, number>; countsFailed?: boolean };
  const upvoteCountsRef = useRef(upvoteCounts);
  upvoteCountsRef.current = upvoteCounts;

  const [filters, setFiltersState] = useState<FilterState>(() => parseFilterParams(searchParams));
  /* Every change a PERSON makes to a filter (a chip, the sheet, the rail) goes through here, so the
     address effect below can tell it from an automatic one: a person's change adds a Back step, an
     automatic one (the address catching up with the page, a subject page writing its own filter)
     replaces the current step. `bakeTextRef` carries the other thing a person's change means: if the
     search text had supplied filters, they are written into the address as real filters and the
     text keeps only its leftover words, so removing a chip that came from the text really removes it. */
  const userChangeRef = useRef(false);
  const bakeTextRef = useRef(false);
  const setFilters = useCallback((next: FilterState) => {
    userChangeRef.current = true;
    bakeTextRef.current = true;
    setFiltersState(next);
  }, []);
  const [displayedTeachers, setDisplayedTeachers] = useState<Teacher[]>([]);

  /* The mobile and desktop card blocks below each independently re-derived
     firstSubject/firstArea/meta per teacher — string splits/maps/filters/
     joins for up to 24 teachers, TWICE (once per block), on every render of
     this component regardless of cause (a filter chip, a keystroke,
     anything). displayedTeachers only actually changes when a fetch
     resolves; memoising the derived fields once here, keyed on it, cuts
     that redundant work from "every render" to "only when the list
     genuinely changes" — part of the page-wide lag/glitch reports on this
     page. TeacherCard itself is already React.memo'd, but every prop here
     was already a stable primitive, so that memoisation was never the
     bottleneck — this recomputation was. */
  // In-place Teachers/Past-papers toggle — no navigation, same URL, this
  // page's own filter state reused for both. See handleSearchModeChange.
  const [viewMode, setViewMode] = useState<'teachers' | 'papers'>('teachers');
  /* Every match is already in memory (the bank index loads whole), so "more" is
     a longer slice, not another request. The old next-page request asked only the
     empty `papers` table, so this list stopped at 24 of 687 with no word why. */
  const [matchedPapers, setMatchedPapers] = useState<PaperSheetCardPaper[]>([]);
  const [papersShown, setPapersShown] = useState(0);
  const [papersLoading, setPapersLoading] = useState(false);
  const [papersLoadError, setPapersLoadError] = useState(false);
  const bankPapersRef = useRef<PaperSheetCardPaper[] | null>(null);
  const [papersRetryToken, setPapersRetryToken] = useState(0);
  const PAPERS_PAGE_SIZE = 24;
  const papers = useMemo(() => matchedPapers.slice(0, papersShown), [matchedPapers, papersShown]);
  const papersTotal = matchedPapers.length;

  useEffect(() => {
    if (viewMode !== 'papers') return;
    let cancelled = false;

    async function loadBankOnce(): Promise<PaperSheetCardPaper[]> {
      if (bankPapersRef.current) return bankPapersRef.current;
      const rows = await loadPaperIndex();
      const mapped: PaperSheetCardPaper[] = rows.map((b) => {
        // b.subject is the raw bank spelling ("Mathematics"); the site's own
        // vocabulary ("Maths") is what title/subject need to read as, same
        // as every other subject-facing surface -- see subject-vocabulary.ts.
        const subject = bankSubjectToSite(b.subject);
        return {
          id: b.id,
          title: `Class ${b.cls} ${subject}`,
          school: b.school,
          subject,
          class: b.cls,
          board: b.board,
          exam_type: b.exam,
          year: hasYear(b.year) ? Number(String(b.year).slice(0, 4)) : 0,
          file_url: null,
          questionCount: b.questionCount,
          needsReview: b.needsReview,
        };
      });
      bankPapersRef.current = mapped;
      return mapped;
    }

    async function fetchPapers() {
      setPapersLoading(true);
      setPapersLoadError(false);
      try {
        const bank = await loadBankOnce();
        const eq = (want: string[], value: string) =>
          want.length === 0 || want.some((w) => w.toLowerCase() === value.toLowerCase());
        // bank_papers.cls stores numeric classes as Roman numerals ("X"), while
        // filters.classes is Arabic ("10") -- see bankClassMatches. The submitted
        // `papers` list is filtered separately below: its `class` column is
        // already Arabic-numeral native.
        const eqClass = (want: string[], value: string) =>
          want.length === 0 || want.some((w) => bankClassMatches(w, value));
        // p.subject here is the RAW bank subject ("Mathematics"), while
        // filters.subjects carries site-vocabulary labels ("Maths") -- same
        // mismatch class as the Roman-numeral class bug above. bankSubjectMatches
        // is the same helper PaperResults.tsx already uses for this comparison.
        const eqSubject = (want: string[], value: string) =>
          want.length === 0 || want.some((w) => bankSubjectMatches(w, value));
        /* filters.schools holds the FACET LABEL (useSearchIndex's `schools`
           list is deduped through displaySchool -- see school-display.ts), so
           it has to be expanded back to every raw bank_papers.school value a
           merged label covers before it can match either source's raw
           column. */
        const rawSchoolFilters = filters.schools.flatMap((label) => rawSchoolsFor(label));
        const bankMatches = bank.filter((p) =>
          eqSubject(filters.subjects, p.subject) && eqClass(filters.classes, p.class) && eq(filters.boards, p.board)
          && eq(rawSchoolFilters, p.school) && examMatches(filters.examTypes, p.exam_type));

        /* The submitted-paper list is one shared read, filtered here with the same meaning the
           database query had (equals, any of the picked values). A failed read leaves it empty
           rather than hiding the library papers, which are the bulk of this list. */
        const submitted = filterSubmittedPapers(await loadSubmittedPapersOrNone(), {
          subjects: filters.subjects,
          classes: filters.classes,
          boards: filters.boards,
          schools: rawSchoolFilters,
          examTypes: filters.examTypes,
        });
        if (cancelled) return;

        setMatchedPapers([...bankMatches, ...submitted]);
        setPapersShown(PAPERS_PAGE_SIZE);
      } catch {
        if (!cancelled) setPapersLoadError(true);
      } finally {
        if (!cancelled) setPapersLoading(false);
      }
    }

    fetchPapers();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, filters.subjects.join(','), filters.classes.join(','), filters.boards.join(','), filters.schools.join(','), filters.examTypes.join(','), papersRetryToken]);

  const loadMorePapers = useCallback(() => setPapersShown((n) => n + PAPERS_PAGE_SIZE), []);

  const papersInfiniteScrollRef = useInfiniteScroll({
    hasMore: papers.length < papersTotal,
    loading: papersLoading,
    onLoadMore: loadMorePapers,
  });

  const enrichedDisplayedTeachers = useMemo(
    () =>
      displayedTeachers.map((teacher) => {
        const allSubjects = teacher.subjects_from_shikshaq || teacher.subjects?.name || '';
        const subjectList = allSubjects ? allSubjects.split(',').map((s) => s.trim()).filter(Boolean) : [];
        /* F1.2 — the badge always showed the teacher's first/primary subject,
           even when a subject filter was active and the card matched on a
           DIFFERENT subject (a multi-subject teacher filtered on "Maths"
           could show "Commerce" or "History & Civics" instead, if that
           happened to be listed first in their Subjects column). Confirmed
           live at /all-tuition-teachers-in-kolkata?filter_subjects=Maths&
           filter_classes=10&filter_areas=Salt+Lake.

           When a subject filter is active, show the first FILTER value that
           actually appears among this teacher's subject tokens — the same
           whole-token-boundary + synonym rules filterShikshaqRecords already
           uses to decide the teacher matched in the first place (accountancy/
           accounts, computers/computer, drawing variants, social studies =
           history & civics/geography) — now shared with the Area badge below
           via src/lib/teacher-badge-match.ts (`firstMatchingToken`) rather
           than reimplemented per facet. Falls back to the old behaviour
           (first subject, then the joined subjects relation, then the
           generic label) whenever no filter subject actually matches —
           a teacher can match on class/area/etc. while genuinely not
           teaching the filtered subject via a different pathway is not
           possible here (subject is itself part of the match), so this
           fallback path is effectively "no subject filter is active". */
        const matchedFilterSubject = firstMatchingToken(filters.subjects, subjectList, subjectFilterSynonyms);
        const firstSubject = matchedFilterSubject || subjectList[0] || teacher.subjects?.name || 'Tuition Teacher';
        const area = (teacher as { area?: string | null }).area ?? null;
        /* RM1 — same bug as the subject badge above, for Area: under an active
           "Salt Lake" filter, a multi-area teacher's card showed their
           first-listed area (e.g. "Bhowanipore") rather than the area the
           filter actually matched, reading as if the filter had silently
           failed. Show the first active area filter that matches one of this
           teacher's (comma/slash-separated) areas — same whole-token rules
           filterShikshaqRecords/teacher-facet-match.ts uses for Area — and
           fall back to the old first-token behaviour only when no area
           filter is active (or the teacher matched on a different facet). */
        const areaTokens = tokenizeFacetField(area);
        const matchedFilterArea = firstMatchingToken(filters.areas, areaTokens);
        const firstArea = matchedFilterArea || (area ? area.split(',').map((a) => a.trim()).filter(Boolean)[0] : null);
        const meta = [teacher.classes_taught, firstArea].filter(Boolean).join(' · ');
        const experienceYears = deriveExperienceYears((teacher as { _yearStarted?: number | null })._yearStarted);
        return { teacher, firstSubject, firstArea, meta, experienceYears };
      }),
    [displayedTeachers, filters.subjects, filters.areas],
  );
  const [allTeachersData, setAllTeachersData] = useState<Teacher[]>([]);
  const [hasMore, setHasMore] = useState(true);

  // Ref to track if we're updating URL ourselves (to prevent circular updates)
  const isUpdatingUrlRef = useRef(false);
  // Ref to track loading timeout
  const loadingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Ref to debounce filter-driven refetches
  const fetchDebounceRef = useRef<NodeJS.Timeout | null>(null);
  /** True until this page has asked for its first list. */
  const firstListRef = useRef(true);
  // Monotonically increasing id guarding against out-of-order fetch responses: typing quickly
  // can fire overlapping requests, and without this the LAST TO RESOLVE (not the last issued)
  // would win and overwrite newer results with a stale response.
  const fetchIdRef = useRef(0);
  // Whether the base teachers_list fetch hit the pagination safety cap (see MAX_PAGES in lib/browse-list.ts
  // below) and some teachers are therefore not represented in this result set.
  const [resultsTruncated, setResultsTruncated] = useState(false);
  // True when some teachers' details did not load (their rows are missing from the answer).
  const [partialLoad, setPartialLoad] = useState(false);
  // Snapshot of the Shikshaqmine records + effective filters behind the most recent
  // fetch, so the EmptyResults "relax a filter" options can be computed with real
  // counts (components/EmptyResults.md) without a second Supabase round trip.
  const lastQueryRef = useRef<{ shikshaqRecords: any[]; effectiveFilters: FilterState } | null>(null);
  // The unfiltered pool the relax options are counted against (see loadRelaxPool).
  // Null until an over-filtered empty state asks for it, so the ~497 kB is never
  // spent by the overwhelming majority of sessions, which never hit a dead end.
  const [relaxPool, setRelaxPool] = useState<any[] | null>(null);

  /* RM2 — the Filters sheet's own "Show N teachers" CTA lagged ~1.5s behind
     a chip tap (a full debounced network round trip on every toggle, with no
     estimate shown meanwhile), reading as unresponsive even though the chip
     itself toggled instantly. Reuses the SAME unfiltered pool + predicate the
     empty-state relax pills already use above (loadRelaxPool +
     filterShikshaqRecords) instead of a second cache: once loaded, every chip
     tap re-runs the pure, in-memory predicate over ~147 rows and updates the
     count on the next render — no network wait. Prefetched as soon as the
     sheet opens (not on page load, matching the relax-pool comment above:
     the ~497 kB is only worth spending once there's a filters sheet on
     screen to show a count on) so it's normally ready well before the first
     chip tap; if it isn't ready yet, the caller falls back to the
     network-derived `teachers.length` and marks it pending (dimmed + spinner)
     rather than showing a stale confident number. */
  useEffect(() => {
    if (!filterSheetOpen || relaxPool) return;
    let cancelled = false;
    loadRelaxPool()
      .then((rows) => {
        if (!cancelled) setRelaxPool(rows);
      })
      .catch((err: unknown) => {
        // Losing this is not losing the sheet: it just falls back to the
        // network-derived count, pending until that resolves.
        if (import.meta.env.DEV) console.warn('filter-sheet preview pool fetch failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [filterSheetOpen, relaxPool]);

  // Instant (no-network) prospective teacher count for the current chip
  // selection, once the pool above has landed. Shikshaqmine maps 1:1 onto
  // teachers_list (see loadRelaxPool's comment), so this is the same number
  // the server-side path would eventually return.
  const instantFilterPreviewCount = useMemo(() => {
    if (viewMode !== 'teachers' || !relaxPool) return null;
    return filterShikshaqRecords(relaxPool, filters).length;
  }, [viewMode, relaxPool, filters]);

  const filterSheetResultCount = viewMode === 'papers' ? papersTotal : (instantFilterPreviewCount ?? teachers.length);
  // Papers has no client-side pool to compute from, so it stays pending
  // exactly while its own network fetch is in flight; teachers is pending
  // only until the pool above lands (after that every chip tap is instant).
  const filterSheetResultCountPending = viewMode === 'papers' ? papersLoading : instantFilterPreviewCount == null;

  // Cache of the last fetch's enriched (pre-sort) result set + upvote counts, keyed by the
  // searchParams that determined it (everything EXCEPT `sort`). Lets the sort control
  // re-order the whole result set with zero network round trips when only `sort` changes.
  const lastFetchKeyRef = useRef<string | null>(null);
  const lastEnrichedRef = useRef<{ enriched: any[]; upvoteMap: Map<string, number> } | null>(null);

  const CLASSES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'UG'];

  // Real, site-wide approved-review count for the B2 trust slab (design.md §0.10 —
  // every count shown is a real query; PreFooter already drops the "student
  // reviews" line entirely when this stays undefined). Same predicate Index.tsx
  // uses for its own review count. Fetched once, independent of the main
  // teacher-list fetch above.
  const [reviewsCount, setReviewsCount] = useState<number | undefined>(undefined);

  // AppShell renders the B2 pre-footer for this route already (preFooterFor
  // matches BROWSE_PATH); this only hands it the live counts, which AppShell
  // has no way to know on its own.
  // The trust strip is a site-wide claim, so it reads the same listed total as the
  // home page and About (useSiteCounts), not the length of whatever list is loaded.
  const { data: siteCounts } = useSiteCounts();
  useChromeConfig({ preFooter: 'B2', preFooterCounts: { teachers: siteCounts?.teachers ?? undefined, reviews: reviewsCount } });

  /* One shared read (kept five minutes) from the public reviews view. A failure draws no
     reviews line, never a zero. */
  useEffect(() => {
    let cancelled = false;
    loadApprovedReviewCount()
      .then((count) => {
        if (!cancelled) setReviewsCount(count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Real per-subject papers count + distinct-school count for the subject page's
  // "{Subject} papers too" promo card (secondary-01-subject-page.png). Only
  // relevant on the ~35 templated subject routes, so it's scoped to
  // pageContext?.kind === 'subject' and skipped everywhere else. Dropped
  // entirely (see JSX below) if the query fails or returns zero — never a
  // fabricated stat.
  const [subjectPapers, setSubjectPapers] = useState<{ count: number; schools: number } | null>(null);
  useEffect(() => {
    if (pageContext?.kind !== 'subject') {
      setSubjectPapers(null);
      return;
    }
    let cancelled = false;
    /* BOTH paper sources, not just the `papers` table.
       This counted PDFs only, while the CTA beneath it links to a results page
       that merges PDFs with the 619-paper question bank. On the Maths page that
       meant advertising "4 past maths papers" when 197 existed, and on the
       History page the promo did not render at all despite 302 bank papers,
       because the PDF table has no History row. Counting one source and linking
       to another is how a promo ends up understating by 98%.

       Subject is matched through the vocabulary map, so the site's "Maths"
       finds bank rows whose subject is "Mathematics". Only papers a reader can
       open count (not "Coming soon"), so this agrees with the library's totals. */
    Promise.all([loadSubmittedPapersOrNone(), loadPaperIndex().catch(() => [])]).then(([submitted, bankRows]) => {
      if (cancelled) return;
      // Counts what a reader can open: papers still marked "Coming soon" are left out, as everywhere else.
      setSubjectPapers(subjectPromoCounts(pageContext.label, submitted, bankRows));
    });
    return () => {
      cancelled = true;
    };
  }, [pageContext?.kind, pageContext?.label]);

  useEffect(() => {
    // Canonical is handled globally by <CanonicalTag>. When `seo` is set
    // (SubjectPage/BoardPage's ~35 templated routes), <SEOHead> below owns
    // title/description/OG/Twitter/schema instead of this manual effect.
    if (!manageSeo || seo) return;

    document.title = ROUTE_META.allTeachers.title;
    const metaDesc = document.querySelector('meta[name="description"]') as HTMLMetaElement;
    if (metaDesc) metaDesc.setAttribute('content', ROUTE_META.allTeachers.description);
    return () => {
      document.title = DEFAULT_TITLE;
      if (metaDesc) metaDesc.setAttribute('content', DEFAULT_DESCRIPTION);
    };
  }, [manageSeo]);

  // Schema for the generic "/all-tuition-teachers-in-kolkata" route. The ~35
  // templated subject/board routes get CollectionPage+Service+Breadcrumb via
  // seoSchemas below (SEOHead owns injection there); this is the one other
  // real landing page Browse renders (seo unset, pageContext unset), and it
  // had no page-level JSON-LD at all — generateBrowsePageSchemas existed in
  // structuredDataGenerators.ts for exactly this page but was never called
  // from anywhere. Waits for the real fetch to finish so numberOfItems is
  // never a stale/zero count from the loading state.
  useEffect(() => {
    if (!manageSeo || seo || loading) return;
    injectSchemas(generateBrowsePageSchemas({ teacherCount: teachers.length }));
    return () => {
      const existing = document.getElementById('page-schemas');
      if (existing) existing.remove();
    };
  }, [manageSeo, seo, loading, teachers.length]);

  const [subjectsRetry, setSubjectsRetry] = useState(0);
  // True once the subject list failed to load. A `?subject=` address cannot be named without it.
  const [subjectsFailed, setSubjectsFailed] = useState(false);
  useEffect(() => {
    async function fetchSubjects() {
      setSubjectsFailed(false);
      // Check cache first
      const cacheKey = 'subjects';
      const cached = getCache<Subject[]>(cacheKey);
      if (cached) {
        setSubjects(cached);
        return;
      }

      const { data, error } = await supabase
        .from('subjects')
        .select('*')
        .order('name');

      if (error) {
        setSubjectsFailed(true);
        reportLoadError('browse.subjects', error, { what: 'the subject filter', retry: () => setSubjectsRetry((n) => n + 1) });
        return;
      }
      if (data) {
        // Filter out duplicates and fix misspellings
        const seen = new Set<string>();
        const cleanedSubjects = data
          .map((subject: any) => {
            // Fix common misspellings
            let name = subject.name;
            if (name.toLowerCase() === 'englsih') {
              name = 'English';
            }
            return { ...subject, name };
          })
          .filter((subject: any) => {
            // Remove duplicates (case-insensitive)
            const nameLower = subject.name.toLowerCase();
            if (seen.has(nameLower)) {
              return false;
            }
            seen.add(nameLower);
            return true;
          });

        setSubjects(cleanedSubjects);
        // Cache the cleaned subjects
        setCache(cacheKey, cleanedSubjects, CACHE_TTL.SUBJECTS);
      }
    }

    fetchSubjects();
    // Clean up expired cache on mount
  }, [subjectsRetry]);

  // Sync selectedSubject and selectedClass with the address when it changes (Back and Forward included)
  useEffect(() => {
    setSelectedSubject(searchParams.get('subject') || '');
    setSelectedClass(searchParams.get('class') || '');
  }, [searchParams]);

  /* Filters to address. Runs only when the FILTERS changed: when it is the address that changed
     (Back, Forward, a new search) the effect after the intent one brings the filters in line, and
     writing the old filters back here would undo the move.

     A change a person made adds one Back step; anything automatic replaces the current step. Fee
     boxes change on every keystroke, so a second person-made change within a couple of seconds
     of the last one replaces that step too: one burst, one Back step. */
  const prevFiltersRef = useRef(filters);
  const lastPushAtRef = useRef(0);
  useEffect(() => {
    if (prevFiltersRef.current === filters) return;
    // Skip if we're in the middle of syncing from URL
    if (isUpdatingUrlRef.current) {
      return;
    }
    prevFiltersRef.current = filters;
    const byPerson = userChangeRef.current;
    const bakeText = bakeTextRef.current;
    userChangeRef.current = false;
    bakeTextRef.current = false;

    const newParams = filtersToParams(searchParams, filters);

    /* If the search text had supplied filters, a person's change turns them into real filters in
       the address and the text keeps only its leftover words. Otherwise the text would hand a
       removed chip straight back. */
    const q = searchParams.get('q');
    if (byPerson && bakeText && q) {
      const fromText = extractTextFilters(q, subjects);
      if (textHasFilters(fromText)) {
        const rest = leftoverQueryText(q, fromText, subjects);
        if (rest) newParams.set('q', rest);
        else newParams.delete('q');
      }
    }

    // Only update URL if params actually changed (avoid infinite loop)
    const currentParams = searchParams.toString();
    const newParamsStr = newParams.toString();
    if (currentParams !== newParamsStr) {
      isUpdatingUrlRef.current = true;
      const now = Date.now();
      const addStep = byPerson && now - lastPushAtRef.current > 2000;
      if (byPerson) lastPushAtRef.current = now;
      setSearchParams(newParams, { replace: !addStep });
      // Reset flag after a short delay to allow URL update to complete
      setTimeout(() => {
        isUpdatingUrlRef.current = false;
      }, 0);
    }
  }, [filters, searchParams, setSearchParams, subjects]);

  const { intent } = useIntent();

  /* Intent capture. The filter state is the most precise statement of intent
     the site ever gets, and nothing was reading it.

     Two distinctions are deliberate and load-bearing:

     1. The FIRST run is not an explicit choice. Filters arrive pre-hydrated
        from the URL, and on the 35 SEO routes SubjectPage/BoardPage set them
        before the reader touches anything. Recording that as "they picked
        Maths from a dropdown" would let a shared link or a Google result put
        words in someone's mouth. First run records the weaker
        `subject_route_viewed`; every later change is the real thing.
     2. An empty filter set is a statement, not an absence. Clearing filters
        means the old specification no longer applies, so it is recorded as
        such rather than simply not recorded.

     These routes feed the index but never read from it: routeAllowsAdaptation
     keeps every SEO page byte-stable for crawlers. */
  const intentPrimedRef = useRef(false);
  /* Set by applySuggestedChip (further down) when the change about to arrive
     came from tapping a PREDICTED chip, and read then cleared by the effect
     below — the only place that knows how to record it. A ref rather than
     state: it must not cause a render, and it has to survive until the
     filters effect runs. */
  const appliedPredictionRef = useRef(false);
  useEffect(() => {
    const anyApplied =
      filters.subjects.length > 0 ||
      filters.classes.length > 0 ||
      filters.boards.length > 0 ||
      filters.areas.length > 0 ||
      filters.classSize.length > 0 ||
      filters.modeOfTeaching.length > 0 ||
      filters.placeOfTeaching.length > 0 ||
      filters.schools.length > 0 ||
      filters.examTypes.length > 0 ||
      filters.minExperience !== null;
    const feeTouched = filters.minFees != null || filters.maxFees != null;

    /* The whole array of each facet, not the first of it. Someone comparing
       Maths and Physics across two areas has said all four things, and
       truncating to one made the index know strictly less than the URL it
       was reading. */
    if (!intentPrimedRef.current) {
      intentPrimedRef.current = true;
      if (anyApplied) {
        recordSignal('subject_route_viewed', {
          subject: filters.subjects.length > 0 ? filters.subjects : (pageContext?.label ?? null),
          classLevel: filters.classes,
          area: filters.areas,
          board: filters.boards,
          mode: viewMode,
        });
      }
      return;
    }

    if (!anyApplied && !feeTouched) {
      recordSignal('filters_applied', { cleared: true, mode: viewMode });
      return;
    }

    const fromPrediction = appliedPredictionRef.current;
    appliedPredictionRef.current = false;

    recordSignal('filters_applied', {
      fromPrediction,
      subject: filters.subjects,
      classLevel: filters.classes,
      area: filters.areas,
      board: filters.boards,
      classSize: filters.classSize,
      teachingMode: filters.modeOfTeaching,
      placeOfTeaching: filters.placeOfTeaching,
      school: filters.schools,
      examType: filters.examTypes,
      experience: filters.minExperience,
      feeTouched,
      minFees: filters.minFees,
      maxFees: filters.maxFees,
      /* Browse renders both lists behind one toggle, so the mode has to come
         from that toggle. Hardcoding 'teachers' told the index every papers
         search on this page was a teachers search. */
      mode: viewMode,
    });
  }, [filters, pageContext?.label, viewMode]);

  // Address to filters: what the search text says and what the person picked, together.
  useEffect(() => {
    // Skip if we just updated the URL ourselves
    if (isUpdatingUrlRef.current) {
      return;
    }

    /* Per group: if the person picked something there, theirs stand; otherwise the text's. The
       same rule the fetch below uses (mergeTextAndPicked), so the chips always show what the
       results were really filtered by. */
    const searchQuery = searchParams.get('q');
    const urlFilters = parseFilterParams(searchParams);
    const mergedFilters = searchQuery
      ? mergeTextAndPicked(extractTextFilters(searchQuery, subjects), urlFilters)
      : urlFilters;

    // Only update if filters actually differ (prevent unnecessary updates), whatever order the values are in
    if (!filtersEqual(mergedFilters, filters)) {
      // Update filters - the URL sync effect above then writes any the text supplied into the address.
      // Not setFilters: this is the address catching up, not a person's change.
      setFiltersState(mergedFilters);
    }
  }, [searchParams, subjects]); // Don't include filters to prevent loops - only run when searchParams (or the subject list the text is read against) change

  /* The request the page is fetching right now (its normalised key), so the same request arriving
     a second time is recognised and left alone. The subject page writes its own filter into the
     address and the subject list lands a moment later: both used to look like "new filters" and
     each ran the whole teacher fetch again, about 268 kB a time. */
  const inFlightKeyRef = useRef<string | null>(null);
  // The sort now in the address, read when a fetch lands (a sort change must not be lost to a fetch that was already running).
  const sortParamRef = useRef('upvotes');

  useEffect(() => {
    // What will really be asked, worked out once from the address and the subject list. Two
    // addresses that ask the same thing give the same key, whatever order or spelling they use.
    const req = resolveTeacherRequest(searchParams, subjects);
    const requestKey = `${req.key}|${retryToken}`;
    const sortParam = searchParams.get('sort') || 'upvotes';
    sortParamRef.current = sortParam;

    // A `?subject=` address needs the subject list to be named. If the list failed there is nothing
    // to wait for: say so, with a Retry, rather than sit on a skeleton.
    if (req.waitingForSubjects) {
      if (subjectsFailed) {
        setFetchError(true);
        setLoading(false);
      }
      return;
    }

    // Already on its way for exactly this: nothing to start (and nothing to cancel).
    if (inFlightKeyRef.current === requestKey) return;

    async function fetchTeachers() {
      // Claim this fetch's id so we can tell, when it resolves, whether a newer fetch
      // (triggered by the user changing the query/filters again) has since superseded it.
      const myFetchId = ++fetchIdRef.current;
      const isStale = () => fetchIdRef.current !== myFetchId;

      // If ONLY the sort control changed, re-order the already-fetched result set from
      // cache instead of re-running the whole query — the sort applies to the full result
      // set either way, so there's nothing new to fetch.
      if (lastFetchKeyRef.current === requestKey && lastEnrichedRef.current) {
        const { enriched, upvoteMap } = lastEnrichedRef.current;
        const sorted = applySortOrder(enriched, sortParam, upvoteMap);
        setAllTeachersData(sorted);
        const pageSize = 24;
        setDisplayedTeachers(sorted.slice(0, pageSize));
        setTeachers(sorted);
        setHasMore(sorted.length > pageSize);
        /* A filter added and taken away again lands here while the added filter's fetch is still running. Taking
           a new id above made that fetch stale, so it will never clear up after itself: do it here, or the page
           stays "loading" and picking the same filter again is mistaken for a request already on its way. */
        inFlightKeyRef.current = null;
        if (loadingTimeoutRef.current) {
          clearTimeout(loadingTimeoutRef.current);
          loadingTimeoutRef.current = null;
        }
        setLoading(false);
        setFetchError(false);
        return;
      }
      inFlightKeyRef.current = requestKey;

      /* P1-2/P2-5: previous results now stay on screen while this fetch
         resolves, hand-rolling the same shape a `useQuery({ placeholderData:
         keepPreviousData })` migration would give for free — this file's own
         fetch orchestration (server prefilter, chunked slug lookups, the
         relax pool, the sort-only-change cache short-circuit above) is too
         interwoven with plain useState to safely rehost on react-query in
         this pass, so the fix is scoped to the actual symptom instead: this
         used to blank displayedTeachers/allTeachersData to [] the INSTANT a
         filter changed, which is what produced the empty-state or skeleton
         flash CRAFT.md's speed budget forbids (the loading flag below often
         does not flip true for another 150ms, so for that window loading was
         false AND the list was empty). Both arrays are left untouched here
         and only overwritten once new data actually lands (or the fetch
         throws) — see setAllTeachersData/setDisplayedTeachers near the end of
         this effect. hasMore still resets so a stale "load more" sentinel
         doesn't linger past a filter change that shrinks the result set. */
      setHasMore(true);

      // Clear any existing loading timeout
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
      }

      // If there's a search query, show loading immediately to prevent flash of all teachers
      if (req.hasQuery) {
        setLoading(true);
      } else {
        // For filter-only changes, use a delay to prevent flickering on fast filters
      loadingTimeoutRef.current = setTimeout(() => {
        setLoading(true);
      }, 150);
      }

      try {
        /* What the person picked and what the typed words say, together (lib/browse-filters.ts): per
           group, a pick stands, otherwise the text's. Picks used to be thrown away whenever there was
           any text. */
        const {
          searchQuery,
          isNameSearch,
          text: extractedFilters,
          effective: effectiveFilters,
          picked: pickedFilters,
          hasPicked: hasActiveFilters,
          hasEffective: hasActiveFiltersAfterExtraction,
        } = req;

        // Name search needs to fuzzy-scan every teacher's name — it can't be pushed
        // server-side without a dedicated search index/RPC, so that path keeps the
        // original full-fetch strategy (now from the cached full list when there is one).
        // Structural filters WITHOUT a name search are the common case (every "Apply filter"
        // click) and get the server-side-prefiltered path below.

        let truncated = false;
        let teachersData: any[] = [];
        let allShikshaqData: any[] | null = null;
        let filteredTeachers: any[] = [];
        let namedSlugs = new Set<string>();
        let somePartial = false;

        if (hasActiveFiltersAfterExtraction && !isNameSearch) {
          // ---- Server-side filtered path ---- (loadFiltered, above the component)
          const found = await loadFiltered(req.key, effectiveFilters);
          if (isStale()) return;
          allShikshaqData = found.candidateRecords;
          teachersData = found.teachersData;
          truncated = found.truncated;
          lastQueryRef.current = { shikshaqRecords: found.candidateRecords, effectiveFilters };
          filteredTeachers = teachersData;
        } else {
          // ---- Full-fetch path (name search, or the unfiltered default view) ----
          /* The full teacher list is the same rows whatever the search or filters are (they are
             applied to it afterwards), so a name search reads the kept list too instead of
             downloading every teacher again after each pause in typing. */
          const list = await loadBrowseList();
          if (isStale()) return;
          teachersData = list.rows;
          truncated = list.truncated;

          if (teachersData.length > 0) {
            /* Chunking mechanics and the is_paused fallback now live in
               lib/teachers.ts. SHIKSHAQ_COLUMNS is passed IN rather than moved,
               because it is FilterState-aware and belongs to this file. */
            const chunked = await fetchShikshaqmineChunked({
              slugs: teachersData.map((t) => t.slug),
              columns: SHIKSHAQ_COLUMNS,
              chunkSize: 200,
              isStale,
              cache: {
                key: (slugs, withPaused) =>
                  getShikshaqmineChunkCacheKey(slugs) + (withPaused ? '_ispaused' : '_nopaused'),
                get: (key) => getCache<any[]>(key),
                set: (key, rows) => setCache(key, rows, Math.min(CACHE_TTL.SHIKSHAQMINE_CHUNK, BROWSE_CACHE_MS)),
              },
            });
            if (isStale()) return;

            allShikshaqData = chunked.rows;
            // Some teachers' details did not arrive: say so below the heading (with a Retry) rather than showing a short list as complete.
            somePartial = chunked.partialFailure;

            if (allShikshaqData.some((r: any) => 'is_paused' in r)) {
              const pausedSlugs = new Set(allShikshaqData.filter((r: any) => r.is_paused).map((r: any) => r.Slug));
              if (pausedSlugs.size > 0) teachersData = teachersData.filter((t) => !pausedSlugs.has(t.slug));
            }
          }

          filteredTeachers = teachersData;

          // Smart Search Logic: Handle both Name Search and Filters
          // 1. If filters found, extract name part from remaining query
          // 2. If no filters found, treat entire query as name search
          // 3. When both present, prioritize name matches but apply filters
          let namePart = '';
          let nameSearchResults: Teacher[] = [];
          let nameSearchResultsWithScores: Array<{ item: Teacher; score: number }> = [];

          if (isNameSearch) {
            if (hasActiveFiltersAfterExtraction) {
              namePart = extractNameFromQuery(searchQuery!, extractedFilters, subjects);
              if (namePart.length >= 3) {
                nameSearchResultsWithScores = searchByNameWithScores(teachersData, namePart);
                nameSearchResults = nameSearchResultsWithScores.map((r) => r.item);
              }
            } else {
              nameSearchResults = searchByName(teachersData, searchQuery!.trim());
            }
          }

          if (nameSearchResults.length > 0 && !hasActiveFiltersAfterExtraction) {
            filteredTeachers = nameSearchResults;
          } else if (allShikshaqData && hasActiveFiltersAfterExtraction) {
            const recordsToFilter = allShikshaqData;
            const matchingSlugs = filterShikshaqRecords(recordsToFilter, effectiveFilters).map((r: any) => r.Slug);
            lastQueryRef.current = { shikshaqRecords: recordsToFilter, effectiveFilters };
            // Was matchingSlugs.includes(t.slug) inside this filter -- an O(n) array
            // scan run once per teacher, so up to ~3000 teachers x ~3000 matching
            // slugs (both capped at MAX_PAGES*PAGE_SIZE in lib/browse-list.ts /
            // SHIKSHAQ_PREFILTER_LIMIT) was up to ~9M string comparisons on every
            // filtered fetch on this, the full-fetch (name-search) path. A Set
            // lookup is O(1) per teacher instead.
            const matchingSlugSet = new Set(matchingSlugs);
            filteredTeachers = teachersData.filter((t) => matchingSlugSet.has(t.slug));

            if (nameSearchResultsWithScores.length > 0) {
              const nameScoreMap = new Map<string, number>();
              nameSearchResultsWithScores.forEach(({ item, score }) => nameScoreMap.set(item.slug, score));
              const nameMatches: Array<{ teacher: Teacher; score: number }> = [];
              const nonNameMatches: Teacher[] = [];
              filteredTeachers.forEach((teacher) => {
                const score = nameScoreMap.get(teacher.slug);
                if (score !== undefined) nameMatches.push({ teacher, score });
                else nonNameMatches.push(teacher);
              });
              nameMatches.sort((a, b) => a.score - b.score);
              filteredTeachers = [...nameMatches.map((m) => m.teacher), ...nonNameMatches];
            }
          } else if ((searchQuery || hasActiveFilters) && !allShikshaqData) {
            if (searchQuery && !hasActiveFiltersAfterExtraction) {
              filteredTeachers = searchByName(teachersData, searchQuery.trim());
            } else if (hasActiveFiltersAfterExtraction) {
              filteredTeachers = [];
            } else {
              filteredTeachers = teachersData;
            }
          } else if (searchQuery && !hasActiveFiltersAfterExtraction && nameSearchResults.length === 0) {
            filteredTeachers = [];
          }

          // The words were read as filters, but a teacher has exactly that name: that teacher is who was asked for.
          if (isNameSearch && hasActiveFiltersAfterExtraction) {
            let named = teachersNamed(teachersData as Teacher[], searchQuery!);
            const ownPicks = picksBeyondText(extractedFilters, pickedFilters);
            if (named.length > 0 && anyFilterOn(ownPicks, false)) {
              const fits = new Set(filterShikshaqRecords(allShikshaqData ?? [], ownPicks).map((r: any) => r.Slug));
              named = named.filter((t) => fits.has(t.slug));
            }
            namedSlugs = new Set(named.map((t) => t.slug));
            filteredTeachers = [...named, ...filteredTeachers.filter((t) => !namedSlugs.has(t.slug))];
          }
        }

        setResultsTruncated(truncated);

        // ---- Enrichment (shared by both fetch paths) ----
        const shikshaqMap = new Map<string, any>();
        if (allShikshaqData) {
          allShikshaqData.forEach((record: any) => {
            shikshaqMap.set(record.Slug, {
              subjects: record.Subjects,
              // A newly approved teacher has only the filter column filled in.
              classes: record['Classes Taught'] || convertClassesToRoman(record['Classes Taught for Backend']),
              modeOfTeaching: record['Mode of Teaching'],
              sirMaam: record["Sir/Ma'am?"],
              area: record.Area || null,
              minFees: record['Min Fees'] != null ? Number(record['Min Fees']) : null,
              maxFees: record['Max Fees'] != null ? Number(record['Max Fees']) : null,
              yearStarted: record['Years they started teaching'] ? parseInt(record['Years they started teaching']) : null,
            });
          });
        }

        const enrichedTeachers = filteredTeachers.map((teacher) => {
          const info = shikshaqMap.get(teacher.slug);
          return {
            ...teacher,
            subjects_from_shikshaq: info?.subjects || null,
            classes_taught: info?.classes || null,
            mode_of_teaching: info?.modeOfTeaching || null,
            sir_maam: info?.sirMaam || null,
            area: info?.area || null,
            _minFees: info?.minFees ?? null,
            _maxFees: info?.maxFees ?? null,
            _yearStarted: info?.yearStarted ?? null,
            _named: namedSlugs.has(teacher.slug),
          };
        });

        // Read, do not fetch — see the note on upvoteCountsRef above.
        const upvoteMap = upvoteCountsRef.current;

        // A newer fetch (from a filter/query change that happened while this one was in
        // flight) has already superseded this response — discard it instead of clobbering
        // the newer results with stale ones.
        if (isStale()) return;

        lastFetchKeyRef.current = requestKey;
        lastEnrichedRef.current = { enriched: enrichedTeachers, upvoteMap };
        setPartialLoad(somePartial);

        const sortedTeachers = applySortOrder(enrichedTeachers, sortParamRef.current, upvoteMap);

        setAllTeachersData(sortedTeachers);
        // Page size 24, loaded by the infinite-scroll sentinel further down.
        const pageSize = 24;
        setDisplayedTeachers(sortedTeachers.slice(0, pageSize));
        setTeachers(sortedTeachers); // Keep for count display
        setHasMore(sortedTeachers.length > pageSize);
        setFetchError(false);
      } catch (error) {
        if (import.meta.env.DEV) {
          console.error('Error fetching teachers:', error);
        }
        if (!isStale()) setFetchError(true);
      } finally {
        /* Only the most recent fetch owns the loading indicator; a stale fetch
           finishing later must not flip loading back off underneath the active
           one.

           Written as a positive condition rather than an early `return`,
           because a return inside finally discards anything propagating out of
           try/catch. It swallows nothing today -- the catch above handles its
           error and does not rethrow -- but it would silently eat an exception
           the moment that catch started rethrowing, and that is exactly the
           kind of change nobody would connect to this block. Same behaviour,
           no hazard. */
        if (!isStale()) {
          // Finished (or failed): the same request may be started again, e.g. by Retry.
          inFlightKeyRef.current = null;
          if (loadingTimeoutRef.current) {
            clearTimeout(loadingTimeoutRef.current);
            loadingTimeoutRef.current = null;
          }
          setLoading(false);
        }
      }
    }

    // Debounce filter-driven refetches to avoid rapid-fire queries when toggling filters
    if (fetchDebounceRef.current) {
      clearTimeout(fetchDebounceRef.current);
    }
    // Was 0ms for text search — every keystroke fired the full fetch +
    // Shikshaqmine-enrichment pipeline immediately, which is exactly what
    // made typing a name feel slow (a network round trip and a re-render
    // per character, sometimes arriving out of order). Debounced like every
    // other filter now, letting keystrokes coalesce into one request.
    // The first list of the page has nothing to wait for: nobody has typed or tapped yet.
    const debounceMs = firstListRef.current ? 0 : req.searchQuery ? 300 : 250;
    fetchDebounceRef.current = setTimeout(() => {
      firstListRef.current = false;
      fetchTeachers();
    }, debounceMs);

    return () => {
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
        loadingTimeoutRef.current = null;
      }
      if (fetchDebounceRef.current) {
        clearTimeout(fetchDebounceRef.current);
        fetchDebounceRef.current = null;
      }
    };
  }, [searchParams, subjects, retryToken, subjectsFailed]);

  /* The list can land before the upvote counts do (a first visit asks for both). It was then ordered
     as if nobody had any upvotes, i.e. A to Z, and stayed that way. When the counts arrive after a list
     that was sorted without them, sort it again (same rows, at least as many on screen as before). */
  useEffect(() => {
    const kept = lastEnrichedRef.current;
    if (!kept || kept.upvoteMap.size > 0 || upvoteCounts.size === 0) return;
    lastEnrichedRef.current = { enriched: kept.enriched, upvoteMap: upvoteCounts };
    if (sortParamRef.current !== 'upvotes') return;
    const sorted = applySortOrder(kept.enriched, 'upvotes', upvoteCounts);
    setAllTeachersData(sorted);
    setDisplayedTeachers((shown) => sorted.slice(0, Math.max(shown.length, 24)));
    setTeachers(sorted);
  }, [upvoteCounts]);

  /* A person who asks again (Retry, or pulling the page down) wants fresh rows, not the five
     minutes of kept ones. The subject list is asked again too when that is what failed. */
  const handleRetry = () => {
    prefilterCache.clear();
    forgetBrowseList();
    setFetchError(false);
    if (subjectsFailed) setSubjectsRetry((n) => n + 1);
    setRetryToken((t) => t + 1);
  };

  const handleSubjectChange = (value: string) => {
    setSelectedSubject(value);
    const next = new URLSearchParams(searchParams);
    if (value && value !== 'all') {
      next.set('subject', value);
    } else {
      next.delete('subject');
    }
    setSearchParams(next);
  };

  const handleClassChange = (value: string) => {
    setSelectedClass(value);
    const next = new URLSearchParams(searchParams);
    if (value && value !== 'all') {
      next.set('class', value);
    } else {
      next.delete('class');
    }
    setSearchParams(next);
  };

  // Sort control state lives directly in the `sort` URL param (no separate React state
  // needed) so it round-trips through back/forward and share links like every other filter.
  const currentSort = searchParams.get('sort') || 'upvotes';
  const handleSortChange = (value: string) => {
    const newParams = new URLSearchParams(searchParams);
    if (value && value !== 'upvotes') {
      newParams.set('sort', value);
    } else {
      newParams.delete('sort');
    }
    setSearchParams(newParams);
  };

  // The search bar's Teachers/Papers toggle doubles as the page-mode switch —
  // flipping to Papers carries the active subject/class/board filters over.
  // Was navigating to `/past-papers` — that route's own general landing
  // page (steps/hero/browse-by-board), not filtered results, so flipping
  // this toggle dropped the visitor on an unfiltered page instead of
  // "just filtering" as asked. That was itself a partial fix — the owner
  // then asked directly for a true same-page toggle, no navigation at all:
  // "you don't have to reload or refresh... simply instead of the teacher
  // cards, the paper cards come up." viewMode below swaps the results panel
  // in place; this page's own subjects/classes/boards filter state is
  // reused as-is for the papers query rather than a second, parallel filter
  // UI, since a teacher's subject/class/board and a paper's are the same
  // three facets on the same URL.
  const handleSearchModeChange = (mode: 'teachers' | 'papers') => {
    setViewMode(mode);
    // mode_changed: typed and weighted (lib/intent/types.ts) but had no
    // producer anywhere in the app until now, same gap as SearchControl's
    // own teachers/papers pill.
    recordSignal('mode_changed', { mode });
  };

  const clearFilters = () => {
    setSelectedSubject('');
    setSelectedClass('');
    setFilters({ ...EMPTY_FILTERS });
    setSearchParams({});
    setDisplayedTeachers([]);
    setHasMore(true);
  };

  // Removes a single value from one of the "More filters" (advanced panel) arrays.
  const removeArrayFilterValue = (
    category: 'subjects' | 'classes' | 'boards' | 'classSize' | 'areas' | 'modeOfTeaching' | 'placeOfTeaching',
    value: string
  ) => {
    setFilters({ ...filters, [category]: filters[category].filter((v) => v !== value) });
  };

  // The quick-pick Subject/Class dropdowns (selectedSubject/selectedClass, URL params
  // `subject`/`class`) and the advanced FilterPanel (filters.subjects/classes, URL params
  // `filter_subjects`/`filter_classes`) are two separate state systems merged with Sets at
  // fetch time (see effectiveSubjectFilters/effectiveClassFilters above). Resolved here to
  // display names/values so the chip row can show BOTH systems' active values as one
  // deduplicated set — a subject picked from the dropdown that's already in the panel's
  // list isn't shown twice, and either chip removes the value from whichever system holds it.
  const quickPickSubjectName = useMemo(() => {
    if (!selectedSubject || selectedSubject === 'all') return null;
    const subject = subjects.find((s) => s.slug === selectedSubject);
    return subject?.name || null;
  }, [selectedSubject, subjects]);
  const quickPickClassValue = selectedClass && selectedClass !== 'all' ? selectedClass : null;

  // Chip per selected value from BOTH the quick-pick dropdowns and the advanced filter
  // panel (URL params filter_*). The free-text q is deliberately not represented here —
  // the spec scopes FilterChips to filter_* (plus the quick-pick subject/class) only.
  const hasFeeFilter = filters.minFees != null || filters.maxFees != null;
  const filterChips: FilterChipItem[] = [
    ...(quickPickSubjectName && !filters.subjects.includes(quickPickSubjectName)
      ? [{ key: `subjects:${quickPickSubjectName}`, label: quickPickSubjectName, onRemove: () => handleSubjectChange('all') }]
      : []),
    ...filters.subjects.map((v) => ({ key: `subjects:${v}`, label: v, onRemove: () => removeArrayFilterValue('subjects', v) })),
    ...(quickPickClassValue && !filters.classes.includes(quickPickClassValue)
      ? [{ key: `classes:${quickPickClassValue}`, label: `Class ${quickPickClassValue}`, onRemove: () => handleClassChange('all') }]
      : []),
    ...filters.classes.map((v) => ({ key: `classes:${v}`, label: `Class ${v}`, onRemove: () => removeArrayFilterValue('classes', v) })),
    ...filters.boards.map((v) => ({ key: `boards:${v}`, label: v, onRemove: () => removeArrayFilterValue('boards', v) })),
    ...filters.classSize.map((v) => ({ key: `classSize:${v}`, label: v === 'Solo' ? 'One-on-one' : v, onRemove: () => removeArrayFilterValue('classSize', v) })),
    ...filters.areas.map((v) => ({ key: `areas:${v}`, label: v, onRemove: () => removeArrayFilterValue('areas', v) })),
    ...filters.modeOfTeaching.map((v) => ({ key: `modeOfTeaching:${v}`, label: v, onRemove: () => removeArrayFilterValue('modeOfTeaching', v) })),
    ...filters.placeOfTeaching.map((v) => ({ key: `placeOfTeaching:${v}`, label: v, onRemove: () => removeArrayFilterValue('placeOfTeaching', v) })),
    ...(filters.minExperience
      ? [{ key: 'minExperience', label: `${filters.minExperience}+ years`, onRemove: () => setFilters({ ...filters, minExperience: null }) }]
      : []),
    // One chip for the pair: the range is one choice, made on one slider.
    ...(hasFeeFilter
      ? [{ key: 'fees', label: `Fee ${formatFeeRange(filters.minFees, filters.maxFees).replace(/^Up/, 'up')}`, onRemove: () => setFilters({ ...filters, minFees: null, maxFees: null }) }]
      : []),
  ];

  /* Suggested (not yet applied) chips — one per slot the intent index already
     knows, offered only while the reader has not touched a filter yet. Once
     any real filter is applied the row disappears rather than sitting beside
     it: at that point filterChips already shows what is active, and a second
     row making the same offer again would just be noise. Distinct from
     FilterChips.tsx on purpose — that component's chips carry a remove (X)
     affordance for something already applied; these carry no such action
     because clicking one APPLIES it, so they render from the plain Chip
     primitive instead of being bolted onto a component built for the
     opposite gesture. */
  const suggestedChips: SuggestedFilterChip[] = filterChips.length === 0 ? suggestedFilterChips(intent) : [];

  const applySuggestedChip = (chip: SuggestedFilterChip) => {
    if (chip.predicted) appliedPredictionRef.current = true;
    switch (chip.kind) {
      case 'subject':
        setFilters({ ...filters, subjects: [chip.value] });
        break;
      case 'area':
        setFilters({ ...filters, areas: [chip.value] });
        break;
      case 'classLevel':
        setFilters({ ...filters, classes: [chip.value] });
        break;
      case 'board':
        setFilters({ ...filters, boards: [chip.value] });
        break;
    }
  };

  // Whether the page is showing the unfiltered, un-searched default view — the only
  // context where a "Featured teachers" shelf makes sense (mixing it into an already-
  // filtered/searched result set would be confusing, and would mean re-deriving which
  // featured teachers also match the active filters for no real benefit).
  /* activeFilterCount(filters) is what the Filters badge itself counts, and it
     has to be in here too. Without it a filter that produces no removable chip
     (a rate ceiling, a mode, a board) left isDefaultView true, so a search that
     genuinely matched nobody rendered the "Kolkata's verified tutors, across
     every subject and board" line — an advert, under a heading reading "0
     tuition teachers", with no way to clear the filter that emptied the page.
     The over-filtered state and its Clear filters button now show whenever any
     filter is actually on. */
  const isDefaultView =
    !searchParams.get('q') &&
    !selectedSubject &&
    !selectedClass &&
    filterChips.length === 0 &&
    activeFilterCount(filters) === 0;

  /* sortedSubjectsForDisplay was removed with the subject quick-pick pills —
     it had no other reader, so keeping it would have meant sorting the subject
     list on every change for nobody. */

  // Generate dynamic heading based on filters
  const getHeading = () => {
    // Priority: search query > subject/class/board filters
    if (searchParams.get('q')) {
      return `Search results for "${searchParams.get('q')}"`;
    }

    // Get active filters
    const subjectFromUrl = selectedSubject || null;
    const subjectFromFilters = filters.subjects[0] || null;
    const activeClass = selectedClass || filters.classes[0] || null;
    const activeBoard = filters.boards[0] || null;

    // Find subject name - check URL param first (slug), then advanced filters (direct name)
    let subjectName = null;
    if (subjectFromUrl) {
      const subject = subjects.find(s => s.slug === subjectFromUrl);
      subjectName = subject?.name || subjectFromUrl.charAt(0).toUpperCase() + subjectFromUrl.slice(1);
    } else if (subjectFromFilters) {
      subjectName = subjectFromFilters;
    }

    // Build heading: include board when selected
    const citySuffix = activeBoard ? ` in Kolkata for ${activeBoard}` : ' in Kolkata';
    if (subjectName && activeClass && activeBoard) {
      return `All Class ${activeClass} ${subjectName} teachers${citySuffix}`;
    } else if (subjectName && activeClass) {
      return `All Class ${activeClass} ${subjectName} teachers${citySuffix}`;
    } else if (subjectName && activeBoard) {
      return `All ${subjectName} teachers${citySuffix}`;
    } else if (subjectName) {
      return `All ${subjectName} teachers in Kolkata`;
    } else if (activeClass && activeBoard) {
      return `All Class ${activeClass} teachers${citySuffix}`;
    } else if (activeClass) {
      return `All Class ${activeClass} teachers in Kolkata`;
    } else if (activeBoard) {
      return `All Tuition Teachers in Kolkata for ${activeBoard}`;
    }

    return 'All Tuition Teachers in Kolkata';
  };

  /* Owner override, 2026: was an explicit "Load more" button, deliberately
     never infinite scroll per Browse.md. Switched to a scroll-triggered
     sentinel (useInfiniteScroll) instead, superseding that rule for this
     page. Still page size 24, still client-side (slices the already-fetched
     allTeachersData — no network round trip, so there is no real "loading"
     state to show between batches). */
  const handleLoadMore = useCallback(() => {
    const pageSize = 24;
    const currentCount = displayedTeachers.length;
    const nextBatch = allTeachersData.slice(currentCount, currentCount + pageSize);
    setDisplayedTeachers((prev) => [...prev, ...nextBatch]);
    setHasMore(currentCount + pageSize < allTeachersData.length);
  }, [displayedTeachers.length, allTeachersData]);

  const teachersInfiniteScrollRef = useInfiniteScroll({
    hasMore,
    loading: false,
    onLoadMore: handleLoadMore,
  });

  // EmptyResults relax options: for each applied filter (the same values FilterChips
  // shows), re-run the last query with that one value dropped and offer the ones that
  // would return results, "Without {value} · {n}", highest count first, max 3
  // (components/EmptyResults.md). Falls back to a single "Clear all filters" option
  // when nothing would relax into results, or when the empty state isn't filter-driven.
  // A dead end is the only place the unfiltered pool is worth its ~497 kB, so it
  // is fetched when one is actually on screen rather than kept warm on every
  // search. Once loaded it stays for the session; the pills appear as soon as it
  // lands, which is why the empty state renders without them first.
  const isDeadEnd = !loading && !fetchError && displayedTeachers.length === 0;
  useEffect(() => {
    if (!isDeadEnd || relaxPool) return;
    let cancelled = false;
    loadRelaxPool()
      .then((rows) => {
        if (!cancelled) setRelaxPool(rows);
      })
      .catch((err: unknown) => {
        // Losing the pills is not losing the empty state: the headline and the
        // Clear filters button are already rendered and remain the way out.
        if (import.meta.env.DEV) console.warn('relax pool fetch failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [isDeadEnd, relaxPool]);

  const emptyStateOptions = useMemo(() => {
    const fallback = [{ label: 'Clear all filters', onClick: clearFilters }];
    if (loading || displayedTeachers.length > 0) return fallback;

    const ctx = lastQueryRef.current;
    if (!ctx) return fallback;

    /* A name search narrows the results but not this pool, so every count would
       promise teachers the name filter then removes. No pool, no pills — the
       headline and Clear filters still stand. */
    if ((searchParams.get('q') ?? '').trim().length >= 3) return fallback;

    /* The pool must be one the filters have NOT been applied to. Until it
       lands, there is nothing honest to count: ctx.shikshaqRecords is the
       server-prefiltered set, and counting that is what made every pill read 0. */
    const pool = relaxPool;
    if (!pool) return fallback;

    type Category = 'subjects' | 'classes' | 'boards' | 'classSize' | 'areas' | 'modeOfTeaching' | 'placeOfTeaching' | 'minExperience';
    const entries: Array<{ category: Category; value: string; label: string }> = [
      ...filters.subjects.map((v) => ({ category: 'subjects' as const, value: v, label: v })),
      ...filters.classes.map((v) => ({ category: 'classes' as const, value: v, label: `Class ${v}` })),
      ...filters.boards.map((v) => ({ category: 'boards' as const, value: v, label: v })),
      ...filters.classSize.map((v) => ({ category: 'classSize' as const, value: v, label: v === 'Solo' ? 'One-on-one' : v })),
      ...filters.areas.map((v) => ({ category: 'areas' as const, value: v, label: v })),
      ...filters.modeOfTeaching.map((v) => ({ category: 'modeOfTeaching' as const, value: v, label: v })),
      ...filters.placeOfTeaching.map((v) => ({ category: 'placeOfTeaching' as const, value: v, label: v })),
      ...(filters.minExperience
        ? [{ category: 'minExperience' as const, value: filters.minExperience, label: `${filters.minExperience}+ years` }]
        : []),
    ];
    if (entries.length === 0) return fallback;

    const withoutOne = (base: FilterState, category: Category, value: string): FilterState => {
      switch (category) {
        case 'subjects': return { ...base, subjects: base.subjects.filter((v) => v !== value) };
        case 'classes': return { ...base, classes: base.classes.filter((v) => v !== value) };
        case 'boards': return { ...base, boards: base.boards.filter((v) => v !== value) };
        case 'classSize': return { ...base, classSize: base.classSize.filter((v) => v !== value) };
        case 'areas': return { ...base, areas: base.areas.filter((v) => v !== value) };
        case 'modeOfTeaching': return { ...base, modeOfTeaching: base.modeOfTeaching.filter((v) => v !== value) };
        case 'placeOfTeaching': return { ...base, placeOfTeaching: base.placeOfTeaching.filter((v) => v !== value) };
        case 'minExperience': return { ...base, minExperience: null };
        default: return base;
      }
    };

    const scored = entries
      .map((entry) => {
        const without = withoutOne(ctx.effectiveFilters, entry.category, entry.value);
        const n = filterShikshaqRecords(pool, without).length;
        return { entry, n };
      })
      .filter((s) => s.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 3);

    if (scored.length === 0) return fallback;

    return scored.map(({ entry, n }) => ({
      label: `Without ${entry.label} · ${n}`,
      onClick: () => {
        if (entry.category === 'minExperience') {
          setFilters({ ...filters, minExperience: null });
        } else {
          removeArrayFilterValue(entry.category, entry.value);
        }
      },
    }));
  }, [loading, displayedTeachers.length, filters, relaxPool, searchParams]);

  // Templated first-fold copy/colour (VISUAL_DIRECTION.md §9a "SEO subject/board
  // pages" ruling + REFERENCE_DEVICES.md's wayfinding table: subject = signpost,
  // board = route marker/secondary). Subjects get their real getSubjectPalette()
  // colour; boards (not subject-coded) use brand blue as the "route marker"
  // secondary accent. Falls back to brand orange for the generic /all- route.
  // `getSubjectPalette` already degrades unknown subjects to a legible neutral
  // (never grey-on-grey), so subjects outside the 8 seeds — e.g. Bengali — still
  // read as intentional rather than broken.
  // pageContext (SubjectPage/BoardPage) still drives a themed accent used on
  // the h1's sub-line for the ~35 SEO routes, so they keep reading as
  // bespoke even though the control block itself is the standard near-black
  // (design.md §1 control block is one fixed treatment, not per-route).
  const isSubjectPage = pageContext?.kind === 'subject';
  const subjectPaletteForContext = pageContext?.kind === 'subject' ? getSubjectPalette(pageContext.label) : null;
  const headerAccent = subjectPaletteForContext?.solid ?? (pageContext?.kind === 'board' ? 'hsl(var(--brand-blue))' : null);
  // getHeading() already gives the exact, precise "All {subject} teachers in
  // Kolkata"-style heading pageContext needs; the h1 below uses the real
  // count instead (design.md's binding Browse spec), so pageContext's
  // heading text becomes the sub-line, not a separate templated title.
  const pageContextLine = pageContext
    ? pageContext.kind === 'subject'
      ? `${pageContext.label} teachers`
      : `${pageContext.label} board`
    : null;

  // Sub-line under the h1 -- copy.md Section 4 gives "Maths . Class 10 . within
  // 5 km of Lalpur" as an illustrative example; there is no real distance/radius
  // query behind a "within N km" claim (design.md Section 0 rule 10 forbids a
  // number that cannot be fetched), so the sub-line is built from the actual
  // active facets only and simply omits parts that are unset.
  const activeSubjectLabel = quickPickSubjectName || filters.subjects[0] || null;
  const activeClassLabel = quickPickClassValue ? `Class ${quickPickClassValue}` : filters.classes[0] ? `Class ${filters.classes[0]}` : null;
  const activeAreaLabel = filters.areas[0] || null;
  const subLineParts = [pageContextLine, activeSubjectLabel, activeClassLabel, activeAreaLabel].filter(Boolean) as string[];
  /* '…', not '...': the real ellipsis character, matching 'Loading teachers…'
     and 'Loading…' elsewhere in this same file.
     `hasZeroResults` exists because DESIGN_SYSTEM.md §13 forbids advertising
     emptiness — rendering "0 tuition teachers in Kolkata" as the loudest
     element on the page states the opposite of what this hub is for. The
     count itself stays real wherever there IS one. */
  /* Only '…' on a genuine first load (nothing counted yet) — a filter-driven
     refetch keeps showing the PREVIOUS real count instead of blanking to an
     ellipsis, matching the "previous results stay visible" fix above rather
     than fighting it with a header that still flickers. */
  const resultCountLabel = loading && teachers.length === 0 ? '…' : teachers.length;
  const hasZeroResults = !loading && teachers.length === 0;
  /* A subject page with nobody on it yet, and nothing else narrowing it: there are no filters to blame, no areas to pick
     and no "teachers above". */
  const nobodyYet =
    isSubjectPage && !locality && hasZeroResults && !fetchError && !searchParams.get('q') && !quickPickClassValue &&
    activeFilterCount({ ...filters, subjects: [] }) === 0;
  const sortPills: { value: string; label: string }[] = [
    { value: 'upvotes', label: 'Most upvoted' },
    { value: 'experience', label: 'Experience' },
    { value: 'fees', label: 'Fees' },
    { value: 'name', label: 'Name' },
  ];
  const filterCount =
    activeFilterCount(filters) +
    (activeSubjectLabel && !filters.subjects.includes(activeSubjectLabel) ? 1 : 0) +
    (quickPickClassValue && !filters.classes.includes(quickPickClassValue) ? 1 : 0);

  // Phase 13 schema: only built for the ~35 templated subject/board routes
  // (`seo` set by SubjectPage/BoardPage). numberOfItems is the live
  // teachers.length from this component's own fetch -- never hardcoded.
  const seoBreadcrumbs = [
    { name: 'Home', url: '/' },
    { name: pageContext?.label || seo?.title || '', url: location.pathname },
  ];
  const seoSchemas = seo
    ? pageContext?.kind === 'board'
      ? generateBoardPageSchemas({
          board: pageContext.label,
          url: location.pathname,
          description: seo.description,
          teacherCount: teachers.length,
          breadcrumbs: seoBreadcrumbs,
        })
      : generateSubjectPageSchemas({
          subject: pageContext?.label || '',
          url: location.pathname,
          description: seo.description,
          teacherCount: teachers.length,
          breadcrumbs: seoBreadcrumbs,
        })
    : undefined;

  /* Areas for the "{Subject} tuition, by area" chips. Where a locality page
     exists for this subject and area (src/content/locality-pages.generated.ts,
     5+ real teachers) the chip links to it; the rest keep the filter-param link
     the page always had. Locality pages link back to the parent subject page. */
  const subjectBasePath = locality?.subjectPath ?? location.pathname;
  const subjectAreaLinks = (() => {
    if (!isSubjectPage) return [] as Array<{ area: string; to: string }>;
    const own = new Map(LOCALITY_PAGES.filter((p) => p.subjectPath === subjectBasePath).map((p) => [p.area, p.path]));
    const defaults = ['Ballygunge', 'Salt Lake', 'Behala', 'Alipore', 'Gariahat', 'Kasba', 'Howrah', 'Dum Dum'];
    const areas = [...own.keys(), ...defaults.filter((a) => !own.has(a))];
    return areas.map((area) => ({
      area,
      to: own.get(area)
        ?? `${subjectBasePath}?filter_subjects=${encodeURIComponent(SUBJECT_PATH_TO_FILTER[subjectBasePath] ?? pageContext!.label)}&filter_areas=${encodeURIComponent(area)}`,
    }));
  })();

  return (
    <div className="min-h-screen bg-background">
      {seo && (
        <>
          <SEOHead title={seo.title} description={seo.description} canonical={location.pathname} schema={seoSchemas} />
          {seo.content && seo.content.faqs.length > 0 && (
            <FAQSchema faqs={seo.content.faqs} url={location.pathname} />
          )}
        </>
      )}

      {/* handleRetry() is fire-and-forget (bumps retryToken, the real fetch
          runs inside a debounced effect with no promise handle back to here)
          — the pill's minimum on-screen time in the hook covers "refreshing"
          feels instant even when it is; the results grid keeps its own
          loading state independently if the real fetch runs long. Disabled
          while the loading skeleton is already showing, so a pull can't
          double-trigger a fetch that's already in flight. */}
      <PullToRefresh onRefresh={handleRetry} disabled={loading}>
      {/* Owner correction: edge-to-edge (0 gutter) is the intended
          pattern here — a prior pass wrapped this in PageContainer to
          match PastPapers/TeacherProfile's hand-rolled centred column,
          backwards from what the handoff actually calls for. Kept the
          `<main>` landmark that pass added (this route never had one),
          just without the width cap. */}
      <main>
      <BentoStack>

      {/* Handoff B-002: the near-black control block becomes the stack's
          bone header panel — one dark surface on this page (the footer), not
          two fighting the tinted result cards. */}
      {/* px-[22px]: B-002 writes this panel as `pt-[14px] pb-5` and says
          nothing about the sides, so it had been sitting on BentoPanel's 20px
          default — but Browse Redesign.dc.html measures 14/22/20, and every
          other header panel in the family (Home, About, Contact, Help,
          Subjects, Schools) is 22px in its own geometry appendix. */}
      <BentoPanel fill="card" edge="top" className="px-[22px] pt-[14px] pb-5">
        {/* Handoff B-003: its own 44px row, lucide ArrowLeft (not the literal
            glyph), warm-secondary ink. */}
        <Link
          to={isSubjectPage ? '/subjects' : '/'}
          className="shikshaq-tap mb-[14px] flex h-11 w-fit items-center gap-1.5 text-[13px] font-semibold text-warm-secondary transition-colors duration-tap hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-lg"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2.25} aria-hidden />
          {isSubjectPage ? 'All subjects' : 'Home'}
        </Link>

        {/* Subject icon tile (secondary-01-subject-page.png): a subject-tinted
            square disc above the h1, templated across the ~35 subject routes
            the same way the rest of this first fold is (VISUAL_DIRECTION.md
            §9a). Not present on the generic /all- route or board routes. */}
        {isSubjectPage && (
          <div className="mb-[14px]">
            <IconDisc
              tone="subject"
              subject={pageContext!.label}
              shape="square"
              size={44}
              className="text-[19px] font-black"
            >
              {pageContext!.label.charAt(0).toUpperCase()}
            </IconDisc>
          </div>
        )}

        <h1 className="font-display text-[27px] font-normal leading-[1.05] tracking-[-0.035em] tabular-nums text-foreground lg:text-[44px] lg:leading-[1.02] lg:tracking-[-0.04em]">
          {/* Board routes take the labelled heading too. They used to fall
              through to the generic count branch, so /icse-…, /cbse-ncert-…,
              /igcse-…, /international-board-… and /state-board-… all rendered
              "147 tuition teachers in Kolkata" with the board name nowhere in
              the h1 — the strongest on-page relevance signal, missing the
              target keyword on five commercial routes whose title tag and URL
              are both built from it. */}
          {viewMode === 'papers' ? (
            /* Client-side toggle only (teachers stays the URL's/crawler's
               default state) — safe to swap the heading without touching
               pageContext's SEO-critical board/subject branch below. */
            <>{papersTotal || ''} past paper{papersTotal === 1 ? '' : 's'} <span className="font-black">in Kolkata</span></>
          ) : pageContext ? (
            <>{pageContext.label} tuition teachers <span className="font-black">in {locality ? `${locality.area}, Kolkata` : 'Kolkata'}</span></>
          ) : (
            /* "147 tuition teachers in Kolkata", not the bare "147 teachers"
               this used to render. Two reasons it has to carry the phrase:
               core-01-browse-teachers.png shows the count and the phrase
               together ("312 tuition teachers in Kolkata"), and every one of
               the ~34 subject routes below already says "<Subject> tuition
               teachers in Kolkata" — this hub, the one they all link to and
               the strongest page on the site, was the only browse h1 dropping
               the phrase its own URL and title tag are built from. The count
               stays real; it just stopped being the whole heading. */
            hasZeroResults ? (
              <>Tuition teachers <span className="font-black">in Kolkata</span></>
            ) : (
              /* Three digits wide from the start: with a bare … the heading was one line on a phone,
                 then two when the number came, and pushed the search box down. */
              <><span className="inline-block min-w-[3ch]">{resultCountLabel}</span> tuition teacher{teachers.length === 1 ? '' : 's'} <span className="font-black">in Kolkata</span></>
            )
          )}
        </h1>
        {viewMode === 'papers' ? null : pageContext ? (
          <p className="mt-1 text-[15px] text-warm-meta">
            {loading
              ? 'Loading teachers…'
              : fetchError && hasZeroResults
                ? 'Teachers could not be loaded'
              : hasZeroResults
                ? (nobodyYet ? `No ${pageContext.label} teacher is listed yet` : 'No teachers match these filters yet')
                : `${resultCountLabel} teacher${teachers.length === 1 ? '' : 's'} in Kolkata`}
          </p>
        ) : subLineParts.length > 0 && (
          <p
            className="mt-1 text-[15px] text-warm-meta"
            style={headerAccent ? { color: headerAccent } : undefined}
          >
            {subLineParts.join(' · ')}
          </p>
        )}

        {!loading && viewMode === 'teachers' && hasFeeFilter && (
          <p className="mt-2 text-[13px] text-warm-meta">Teachers who have not listed a fee are left out.</p>
        )}

        {!loading && resultsTruncated && (
          <p className="mt-2 text-xs font-medium text-warm-meta">
            Showing the first {teachers.length} results. Narrow your search to see more.
          </p>
        )}

        {/* Some teachers' details did not arrive: the list is shorter than it should be, and saying
            nothing would pass it off as complete. */}
        {!loading && viewMode === 'teachers' && partialLoad && (
          <p className="mt-2 text-xs font-medium text-warm-meta" role="status">
            Some teachers could not be loaded, so this list may be short.{' '}
            <button
              type="button"
              onClick={handleRetry}
              className="font-semibold text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Try again
            </button>
          </p>
        )}

        {/* The upvote counts did not load, so "most upvoted" has nothing to go on and the list falls
            back to A to Z. Say so beside the order instead of letting it pass for the real one. */}
        {!loading && viewMode === 'teachers' && countsFailed && currentSort === 'upvotes' && teachers.length > 0 && (
          <p className="mt-2 text-xs font-medium text-warm-meta" role="status">
            Upvote counts did not load, so teachers are in A to Z order for now.
          </p>
        )}

        <div className="mt-3 min-w-0 max-w-[820px]">
          {/* Handoff B-005: drop onDark — the panel is bone now, so the field
              inherits Home's H-009 metrics (60px, rounded-[24px], bg-muted,
              46px submit disc) via heroDesk instead. */}
          {/* alwaysShowModeToggle: the Teachers/Past papers switch belongs here
              as much as on the home desk, and without it this page was the one
              search on the site that could not change what it searched.
              hideFacets: the Subject/Class/Area row duplicated the filter rail
              sitting directly beneath it. */}
          <SearchControl
            align="flex-start"
            stackedToggle
            alwaysShowModeToggle
            hideFacets
            heroDesk
            initialMode="teachers"
            onModeChange={handleSearchModeChange}
          />
        </div>

        {/* Handoff B-006: class quick-picks move inside the header panel,
            directly under the search field — they used to sit in their own
            bare container between two panels, where the seam made them look
            like a dropped element. */}
        {isSubjectPage && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Chip
              tone={!quickPickClassValue ? 'facet-on' : 'facet'}
              size={44}
              onClick={() => handleClassChange('all')}
              aria-pressed={!quickPickClassValue}
            >
              All classes
            </Chip>
            {['9', '10', '11', '12'].map((c) => (
              <Chip
                key={c}
                tone={quickPickClassValue === c ? 'facet-on' : 'facet'}
                size={44}
                onClick={() => handleClassChange(c)}
                aria-pressed={quickPickClassValue === c}
              >
                Class {c}
              </Chip>
            ))}
          </div>
        )}
      </BentoPanel>


      {/* Sticky filter bar (design.md S4 "Browse (S1)"): dark Filters pill
          with an orange count badge (mobile -- desktop uses the persistent
          rail below instead), applied chips, count + sort line. */}
      {/* Handoff B-007: sticky filter bar becomes a floating BentoPanel pill
          row — no hairline, no blur, opaque bg-card. `isolate` stays: without
          its own stacking context this bar can paint above the results grid
          during scroll compositing (observed at 1440px), even though z-30 vs
          the grid's implicit z-0 "should" already resolve it. */}
      {/* lg:hidden when there is nothing to show. The only thing in this bar
          below lg is the Filters button, which is itself lg:hidden — so with no
          chips applied the desktop rendered an empty ~68px white band between
          the search panel and the results. py-2, not py-3: it holds one 44px
          control, and the extra padding made a slim bar chunky.

          lg:px-0 lg:py-2 lg:pl-4, not left to BentoPanel's lg:px-8 lg:py-8
          default: those only cancel px-0/py-2/pl-4 at the base breakpoint —
          tailwind-merge doesn't touch a different variant group — so at lg
          the bar was reverting to 32px padding on every side, measured 108px
          tall for one row of 44px chips. */}
      <BentoPanel
        fill="card"
        className={`sticky top-[80px] z-30 isolate px-0 py-2 pl-4 lg:px-0 lg:py-2 lg:pl-4 ${
          filterChips.length === 0 ? 'lg:hidden' : ''
        }`}
      >
          <div className="flex items-center gap-[8px] pr-4">
            <button
              ref={filtersButtonRef}
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              className="shikshaq-tap flex h-11 flex-none items-center gap-[8px] rounded-full bg-panel px-[16px] text-[14px] font-bold text-background transition-transform duration-tap active:scale-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden />
              Filters
              {filterCount > 0 && (
                <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold tabular-nums text-brand-foreground">
                  {filterCount}
                </span>
              )}
            </button>

            <ScrollRail railClassName="flex-1" fadeFrom="from-card">
              <FilterChips
                mode="teachers"
                chips={filterChips}
                onClearAll={clearFilters}
              />
            </ScrollRail>
          </div>
      </BentoPanel>

      {suggestedChips.length > 0 && (
        <BentoPanel fill="card" className="px-4 py-3">
          <div className="mb-2 text-[13px] font-semibold text-warm-secondary">
            Suggested for you
          </div>
          <div className="flex flex-wrap gap-2">
            {suggestedChips.map((chip) => (
              <Chip
                key={chip.key}
                type="button"
                tone="facet"
                size={38}
                onClick={() => applySuggestedChip(chip)}
              >
                {chip.label}
              </Chip>
            ))}
          </div>
        </BentoPanel>
      )}

      {/* Handoff B-014: the desktop two-column shell (rail + results) is
          unchanged in structure, each side now its own BentoPanel. */}
      <div className="lg:flex lg:items-start lg:gap-0">
        {/* Desktop persistent filter rail (design.md S5 / C-048) -- the
            sheet's content unwrapped, same FilterGroupsBody as the mobile
            sheet. Handoff B-014: FilterRail renders itself as a BentoPanel now. */}
        <FilterRail filters={filters} onFilterChange={setFilters} resultCount={viewMode === 'papers' ? papersTotal : teachers.length} mode={viewMode} />

        {/* Handoff B-011/B-013: results live inside one BentoPanel — list
            states render inside it too, so the panel is never empty while a
            state shows. */}
        <BentoPanel fill="card" className="min-w-0 flex-1 px-4 py-[18px] lg:p-6">
          {/* Handoff B-010: the "Featured teachers" shelf is removed —
              featured teachers already sort first in the results list itself
              (is_featured drives the fetch's order()), so this repeated the
              same people in a second presentation immediately above them.
              Only this render block and its now-dead `featuredTeachers`
              local are deleted; the query, the select and the order() chain
              are untouched. */}

          {/* Five list states (design.md Section 3). */}
          {viewMode === 'papers' ? (
            /* In-place papers mode — same page, same filters, no navigation.
               A simpler subset of PaperResults.tsx's own states (loading/
               error/empty/results/load-more), reusing this page's existing
               subjects/classes/boards filter state rather than a second
               parallel filter UI. */
            <div>
              <h2 className="sr-only">Past papers</h2>
              {papersLoadError ? (
                <ListError onRetry={() => setPapersRetryToken((t) => t + 1)} />
              ) : papersLoading ? (
                <ListLoading count={8} media={96} lines={2} />
              ) : papers.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {papers.map((p) => (
                      <PaperSheetCard key={p.id} paper={p} className="h-full" />
                    ))}
                  </div>
                  {papers.length < papersTotal ? (
                    <div ref={papersInfiniteScrollRef} className="mt-8 h-12" aria-hidden="true" />
                  ) : (
                    <ListEnd count={papers.length} what="papers" />
                  )}
                </>
              ) : (
                <ListEmpty line="No papers match these filters. Try a different subject, class or board." />
              )}
            </div>
          ) : fetchError ? (
            <ListError onRetry={handleRetry} />
          ) : loading && displayedTeachers.length === 0 ? (
            // Only a genuinely first load (nothing to show yet) gets the full
            // skeleton. A filter/search-driven refetch with previous results
            // already on screen falls through to the branch below instead —
            // see the "previous results stay on screen" comment in the fetch
            // effect above for why displayedTeachers isn't cleared first.
            <ListLoading count={8} media={96} lines={2} />
          ) : displayedTeachers.length > 0 ? (
            <div
              // A subtle dim, not a re-skeleton, while a filter-driven refetch
              // is in flight over the results already on screen (P1-2/P2-5).
              className={loading ? 'opacity-60 transition-opacity duration-hover' : 'transition-opacity duration-hover'}
              aria-busy={loading || undefined}
            >
              {/* Each result card titles itself with an h3. Without a section
                  heading above them the page ran h1 -> h3. The h1 already states
                  the count visibly, so this level is supplied to assistive tech
                  only rather than drawing a title the mockup does not show. */}
              <h2 className="sr-only">Teachers</h2>
              {/* Every teacher here travels to a Kolkata address, so a reader in
                  another state is filtering a list that cannot reach them. */}
              <RegionNotice
                className="mb-3"
                onWantRemote={() => {
                  if (!filters.modeOfTeaching.includes('Online')) {
                    setFilters({ ...filters, modeOfTeaching: [...filters.modeOfTeaching, 'Online'] });
                  }
                }}
              />
              {/* Mobile: result rows. Desktop: three-column card grid
                  (design.md Section 5 / C-048). Same data, two TeacherCard variants. */}
              <div className="flex flex-col gap-[10px] stagger-children lg:hidden">
                {enrichedDisplayedTeachers.map(({ teacher, firstSubject, firstArea, meta, experienceYears }, i) => (
                  <Fragment key={teacher.id}>
                  {/* One papers card, after the 6th row and again after the
                      18th. Deep enough in that the reader has actually engaged
                      with the results, and only twice, so it stays a nudge.
                      It draws nothing when the bank has no papers for the
                      filters in play. */}
                  {(i === 6 || i === 18) && (
                    <InlinePapersNudge
                      variant="row"
                      subjects={filters.subjects}
                      classes={filters.classes}
                      boards={filters.boards}
                    />
                  )}
                  <div className="animate-card-blur-in">
                    <TeacherCard
                      id={teacher.id}
                      name={teacher.name}
                      slug={teacher.slug}
                      subject={firstSubject}
                      subjectSlug={teacher.subjects?.slug}
                      imageUrl={teacher.image_url ?? undefined}
                      sirMaam={(teacher as { sir_maam?: string | null }).sir_maam ?? null}
                      meta={meta || undefined}
                      isFeatured={!!teacher.is_featured}
                      variant="row"
                      experienceYears={experienceYears}
                      minFees={(teacher as { _minFees?: number | null })._minFees ?? null}
                      maxFees={(teacher as { _maxFees?: number | null })._maxFees ?? null}
                      area={firstArea}
                      /* First screenful of rows: fetch the photo eagerly at high
                         priority. Same teachers as the grid's first cells, so
                         the browser downloads each URL once for both lists. */
                      priority={i < 3}
                    />
                  </div>
                  </Fragment>
                ))}
              </div>

              {/* 4 columns from xl. At 1900px three columns gave each card a
                  ~450px photo, which is a portrait gallery rather than a list
                  you scan — the whole point of this page is comparing many
                  teachers at once. gap tightened with it. */}
              <div className="hidden grid-cols-3 gap-[14px] stagger-children lg:grid xl:grid-cols-4">
                {enrichedDisplayedTeachers.map(({ teacher, firstSubject, firstArea, meta, experienceYears }, i) => {
                  return (
                    <Fragment key={teacher.id}>
                    {/* Same two positions as the mobile list. In a 3/4-column
                        grid the card simply takes one cell, so the rhythm of
                        the grid is unbroken. */}
                    {(i === 6 || i === 18) && (
                      <InlinePapersNudge
                        variant="card"
                        subjects={filters.subjects}
                        classes={filters.classes}
                        boards={filters.boards}
                      />
                    )}
                    {/* The fetch behind this list can take a few real seconds
                       (Shikshaqmine enrichment over hundreds of rows), and
                       every card used to land in one flat pop the instant it
                       resolved — the wait plus the sudden mass-appear read as
                       broken, not busy. animate-card-blur-in on every card,
                       not just the first row, lets stagger-children's capped
                       per-child delay (0/40/80/120/160ms, then 200ms for
                       everything from the 6th card on) sequence them in one
                       by one instead of all at once — cheap even at 24 cards
                       since the container only ever runs one CSS animation
                       per child, not a JS loop. */}
                    <div className="h-full animate-card-blur-in">
                      <TeacherCard
                        id={teacher.id}
                        name={teacher.name}
                        slug={teacher.slug}
                        subject={firstSubject}
                        subjectSlug={teacher.subjects?.slug}
                        imageUrl={teacher.image_url ?? undefined}
                        sirMaam={(teacher as { sir_maam?: string | null }).sir_maam ?? null}
                        meta={meta || undefined}
                        isFeatured={!!teacher.is_featured}
                        variant="grid"
                        experienceYears={experienceYears}
                        minFees={(teacher as { _minFees?: number | null })._minFees ?? null}
                        maxFees={(teacher as { _maxFees?: number | null })._maxFees ?? null}
                        area={firstArea}
                        priority={i < 4}
                      />
                    </div>
                    </Fragment>
                  );
                })}
              </div>

              {/* Page size 24, now loaded by the sentinel scrolling into view
                  (useInfiniteScroll) instead of a tapped button. */}
              {hasMore ? (
                <div ref={teachersInfiniteScrollRef} className="mt-8 h-8" aria-hidden="true" />
              ) : (
                /* "Widen your area" now clears just the area facet rather than
                   every filter — the sentence names one thing, so it should do
                   that one thing and leave the subject/class the user chose
                   alone. Omitted entirely when no area is set, so the link is
                   never offered with nothing to widen. */
                <ListEnd
                  count={teachers.length}
                  onWiden={
                    filters.areas.length > 0
                      ? () => setFilters({ ...filters, areas: [] })
                      : undefined
                  }
                />
              )}
            </div>
          ) : isDefaultView ? (
            // Empty, no data yet -- never advertise emptiness (design.md Section 3.2).
            // "teachers", not "tutors": the product standardises on teacher
            // everywhere that matters -- the nav label, the h1, the mode
            // toggle, every SEO route slug.
            <ListEmpty line="Kolkata's teachers, across every subject and board." />
          ) : (
            // emptyStateOptions was computed here and rendered nowhere --
            // the measured "Without {filter} - {n}" relax options existed as
            // dead code while the dead end offered only "clear everything".
            <ListOverFiltered onClear={clearFilters} count={filterCount} options={emptyStateOptions} />
          )}
        </BentoPanel>
      </div>

      {/* Handoff B-016: "{Subject} papers too" promo becomes a BentoPanel
          (orange-tinted, indigo CTA into the papers surface, subject filter
          carried through so the handoff lands pre-filtered). Real counts
          only (papers table, is_published + subject match); the whole card
          is skipped if the subject has no published papers rather than
          showing a zero or fabricated stat. */}
      {isSubjectPage && subjectPapers && subjectPapers.count > 0 && (
        <BentoPanel fill="brandTint" className="p-[22px]">
            <h2 className="font-display text-[21px] font-extrabold tracking-[-0.03em] lg:text-[26px] text-brand-deep">
              {pageContext!.label} papers too
            </h2>
            <p className="mt-2 max-w-prose text-body-secondary text-warm-prose lg:text-[16px] lg:leading-[1.65]">
              {/* 2026-09-26: dropped the "from N Kolkata schools" clause --
                  not defensible as genuinely Kolkata, see the coordinator's
                  audit (~38 of 190 raw values). */}
              {subjectPapers.count} past {pageContext!.label} paper{subjectPapers.count === 1 ? '' : 's'}, free to read.
            </p>
            <div className="mt-6">
              {/* h-auto min-h-11 whitespace-normal: a long subject name ("environmental science") wraps
                  inside the button instead of pushing the page wider than a phone. */}
              <Button
                asChild
                variant="indigo"
                size={44}
                className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-center"
              >
                <Link to={`${PAST_PAPERS_PATH}/results?filter_subjects=${encodeURIComponent(pageContext!.label)}`}>
                  Open {pageContext!.label} papers
                </Link>
              </Button>
            </div>
        </BentoPanel>
      )}

      {/* Handoff B-016: "{Subject} tuition, by area" link grid becomes a
          BentoPanel -- real Kolkata localities from utils/searchFacets AREAS
          (the same list the filter panel's Area facet uses), routed through
          the existing filter_areas query param so the URL contract is
          untouched. */}
      {isSubjectPage && !nobodyYet && (
        <BentoPanel fill="card" className="p-[22px]">
          <h2 className="font-display text-[21px] font-extrabold tracking-[-0.03em] lg:text-[26px] text-foreground">
            {pageContext!.label} tuition, by area
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {subjectAreaLinks.map(({ area, to }) => (
              <Link
                key={area}
                to={to}
                className={cn(chipVariants({ tone: 'facet', size: 44 }), 'tap-44 active:scale-press hover:-translate-y-0.5')}
              >
                {area}
              </Link>
            ))}
          </div>
        </BentoPanel>
      )}

      </BentoStack>

      {/* pages.md §6 order: facet chips -> result rows -> papers cross-link
          strip -> area pill grid -> SEO prose block -> B2 strip. The prose
          block used to render first, ahead of the cross-link strip and the
          area grid above -- moved here so it sits last, immediately before
          the B2 strip, matching the spec. Not itself a stack panel — not in
          03's geometry appendix / COVERAGE. */}
      {seo?.content && pageContext && <SEOContentBlock content={seo.content} label={pageContext.label} gharPe={pageContext.kind === 'subject' && !nobodyYet} />}

      </main>
      </PullToRefresh>

      {/* Outside the wrapper on purpose: FilterSheet is a Radix Sheet, which
          portals to document.body regardless of where it's written in JSX —
          it isn't part of the page content the pull gesture shifts. */}
      <FilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        filters={filters}
        onFilterChange={setFilters}
        resultCount={filterSheetResultCount}
        resultCountPending={filterSheetResultCountPending}
        onClear={clearFilters}
        mode={viewMode}
        restoreFocusRef={filtersButtonRef}
      />
    </div>
  );
}
