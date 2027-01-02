import { useCallback, useMemo, useRef, useState } from 'react';
import type Fuse from 'fuse.js';
import { supabase } from '@/integrations/supabase/client';
import { pageAllTeachers } from '@/lib/teachers';
import { loadPausedSlugs, withoutPaused } from '@/lib/paused-teachers';
import { loadSubmittedPapers, type SubmittedPaper } from '@/lib/submitted-papers';
import { loadPaperIndex, hasYear } from '@/lib/question-bank';
import { bankSubjectToSite } from '@/lib/subject-vocabulary';
import { parsePaperQuery, paperQueryHasFacets, paperMatchesParsedQuery, paperTextMatches } from '@/lib/paper-query';
import { extractFiltersFromQuery } from '@/utils/searchKeywordExtractor';
import type * as SearchByName from '@/utils/searchByName';
import { filterShikshaqRecords, fillFilterStateDefaults, hasTeacherFacets } from '@/lib/teacher-facet-match';
import { displaySchool, isRealSchoolLabel, schoolSearchTerms } from '@/lib/school-display';

/** The Shikshaqmine columns filterShikshaqRecords reads for everything a
 *  typed query can say: subject, class, board, area, and "online", "home
 *  tuition", "solo" or "10 years". Without the last four the overlay said
 *  "nothing matches" for "online tuition" while the list found teachers.
 *  Fees are left out: no typed word is read as a fee. */
interface TeacherShikshaqSlice {
  Subjects: string | null;
  'Classes Taught': string | null;
  'Classes Taught for Backend': string | null;
  'School Boards Catered': string | null;
  Area: string | null;
  'Mode of Teaching': string | null;
  'Place of Teaching': string | null;
  'Class Size (Group/ Solo)': string | null;
  'Years they started teaching': string | null;
}

export interface TeacherHit {
  id: string;
  name: string;
  slug: string;
  subjects: string | null;
  location: string | null;
  honorific: string | null;
  is_featured: boolean | null;
  /** null when the row has none, or when the Shikshaqmine slice below failed
   *  to load -- filterShikshaqRecords treats a null/missing column as "no
   *  value", which fails every subject/class/board/area check gracefully
   *  rather than throwing. */
  shikshaq: TeacherShikshaqSlice | null;
}

export interface PaperHit {
  id: string;
  title: string;
  school: string;
  subject: string;
  class: string;
  board: string;
  exam_type: string;
  year: number;
  /* No file_url: nothing reads it, and asking for it made the whole papers
     query 401 for signed-out visitors -- see the select below. */
}

export interface SearchGroups {
  teachers: TeacherHit[];
  papers: PaperHit[];
  teachersTotal: number;
  papersTotal: number;
}

// Module-level cache so every mount of the search control shares one fetch per page session.
let teachersCache: TeacherHit[] | null = null;
let papersCache: PaperHit[] | null = null;
let loadPromise: Promise<void> | null = null;

/* Teachers are read a page at a time (lib/teachers.ts pageAllTeachers: 500 a page, up to four pages)
   in a fixed order, so which teachers are searchable never depends on a server row cap. One request
   used to ask for 2000 rows, but the server answers at most 1000, so the number here was never what
   decided it. */
const TEACHER_INDEX_PAGE = 500;
const TEACHER_INDEX_PAGES = 4;
const PAPER_INDEX_LIMIT = 500;

/* False while the list of paused teachers could not be read: the index is then built without the pause
   filter (better than no search), and ensureLoaded asks again the next time it runs, so the paused
   teachers do not stay in the search for the whole visit. */
let pauseKnown = true;

/* The same for the submitted papers: false while they could not be read. A failed read of that short list must not take
   teacher search away with it, and must not stand as "there are none" for the rest of the visit either. */
let submittedKnown = true;

async function loadIndex(): Promise<void> {
  const [teachersPaged, submittedRows, bankRes] = await Promise.all([
    pageAllTeachers({
      selectCols: 'id,name,slug,subjects,location,honorific,is_featured',
      pageSize: TEACHER_INDEX_PAGE,
      maxPages: TEACHER_INDEX_PAGES,
    }),
    /* The submitted `papers` list is one shared read (lib/submitted-papers.ts, no file_url: the
       column is closed to signed-out visitors and naming it fails the whole request). null = the read
       failed: the index is built without them and ensureLoaded asks again. */
    loadSubmittedPapers().catch(() => null),
    /* The question bank was invisible to search: 193 papers you could reach
       from /past-papers but could not find by typing their school's name.
       It is the light 31KB index, not the 2.5MB bank, and it is caught on its
       own so a bank failure costs the bank rows and never the whole index. */
    loadPaperIndex().catch(() => []),
  ]);

  // One failed request used to be kept as "there are no teachers" for the rest of the visit.
  if (teachersPaged.failed) throw new Error('search index: teachers could not be read');
  let teachersData = teachersPaged.rows as Array<Omit<TeacherHit, 'shikshaq'>>;

  /* Paused listings (the self-service switch on a teacher's dashboard) stay out of search. The list
     is the shared one (lib/paused-teachers.ts). If it cannot be read the index still builds, and
     pauseKnown stays false so the next ensureLoaded tries again. */
  if (teachersData.length > 0) {
    try {
      const paused = await loadPausedSlugs();
      teachersData = withoutPaused(teachersData, paused);
      pauseKnown = true;
    } catch {
      pauseKnown = false;
    }
  }

  /* Facet slice for the "12 math cbse"-style teacher query: teachers_list
     itself carries neither board nor a machine-tokenised class list, only
     Shikshaqmine does (see teacher-facet-match.ts's column notes). Same
     separate/isolated/fail-soft shape as the pause-filter query above --
     a failure here costs facet matching in the overlay (it falls back to
     treating the query as a name search, exactly like today) and never the
     teacher list itself. Intentionally NOT filtered by is_paused or anything
     else: every teacher's row is needed to build the lookup. */
  let shikshaqBySlug = new Map<string, TeacherShikshaqSlice>();
  if (teachersData.length > 0) {
    const { data: shikRows, error: shikError } = await supabase
      .from('Shikshaqmine')
      .select('Slug, Subjects, "Classes Taught", "Classes Taught for Backend", "School Boards Catered", Area, "Mode of Teaching", "Place of Teaching", "Class Size (Group/ Solo)", "Years they started teaching"')
      .returns<Array<{ Slug: string | null } & TeacherShikshaqSlice>>();
    if (shikError && import.meta.env.DEV) {
      console.warn('Search index: teacher facet slice skipped:', shikError.message);
    }
    shikshaqBySlug = new Map(
      (shikRows ?? [])
        .filter((r): r is { Slug: string } & TeacherShikshaqSlice => !!r.Slug)
        .map((r) => [r.Slug, {
          Subjects: r.Subjects,
          'Classes Taught': r['Classes Taught'],
          'Classes Taught for Backend': r['Classes Taught for Backend'],
          'School Boards Catered': r['School Boards Catered'],
          Area: r.Area,
          'Mode of Teaching': r['Mode of Teaching'],
          'Place of Teaching': r['Place of Teaching'],
          'Class Size (Group/ Solo)': r['Class Size (Group/ Solo)'],
          'Years they started teaching': r['Years they started teaching'],
        }]),
    );
  }

  teachersCache = teachersData.map((t) => ({ ...t, shikshaq: shikshaqBySlug.get(t.slug) ?? null }));

  /* Mapped exactly as PastPapers maps them, so a paper found by search and the
     same paper found by browsing read identically. */
  const bankHits: PaperHit[] = (bankRes ?? []).map((b) => {
    // b.subject is the raw bank spelling ("Mathematics"); the site's own
    // vocabulary ("Maths") is what every other subject-facing surface uses
    // -- see src/lib/subject-vocabulary.ts for the full history of this bug.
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
    };
  });
  submittedKnown = submittedRows !== null;
  papersCache = [...submittedPaperHits(submittedRows ?? []), ...bankHits];
}

function submittedPaperHits(rows: SubmittedPaper[]): PaperHit[] {
  return [...rows]
    .sort((x, y) => y.year - x.year || x.id.localeCompare(y.id))
    .slice(0, PAPER_INDEX_LIMIT)
    .map(({ id, title, school, subject, class: cls, board, exam_type, year }) => ({ id, title, school, subject, class: cls, board, exam_type, year }));
}

export function invalidateSearchIndexCache() {
  pauseKnown = true;
  submittedKnown = true;
  teachersCache = null;
  papersCache = null;
  loadPromise = null;
}

const RESULT_LIMIT = 3;
const SUGGEST_LIMIT = 4;

/* fuse.js is real weight (~19KB of its own vendor chunk) that only earns its
   keep once someone actually types into search -- nothing above the fold on
   any route needs a fuzzy-match index before first paint, including the
   Home hero this control renders eagerly in. A static top-level `import
   Fuse from 'fuse.js'` therefore put it in the SAME eager module graph every
   route's entry HTML preloads, whether that route renders a search box or
   not (TeacherProfile and BankPaper never do). Loaded here instead, on
   first actual use (ensureLoaded, called on focus/typing -- see
   SearchControl), and cached at module scope so every later search reuses
   the same constructor without a second network round trip. */
let fuseCtorPromise: Promise<typeof Fuse> | null = null;
function loadFuseCtor(): Promise<typeof Fuse> {
  if (!fuseCtorPromise) fuseCtorPromise = import('fuse.js').then((m) => m.default);
  return fuseCtorPromise;
}

/* searchByName.ts is the name-only fallback matcher (see its use in
   `search()` below) and it ALSO imports fuse.js at its own top level -- a
   static `import { searchByName } from '@/utils/searchByName'` here would
   have re-introduced the exact same eager fuse.js dependency the dynamic
   import above just removed, just one hop further away. Loaded the same
   way, alongside Fuse's own constructor, and cached the same way. */
let searchByNamePromise: Promise<typeof SearchByName> | null = null;
function loadSearchByName(): Promise<typeof SearchByName> {
  if (!searchByNamePromise) searchByNamePromise = import('@/utils/searchByName');
  return searchByNamePromise;
}

export function useSearchIndex() {
  /* Always starts false, even when teachersCache/papersCache are already
     warm from an earlier mount: `ready` now means "papersFuse.current is
     built," which the render-body effect below sets asynchronously (Fuse's
     constructor is a dynamic import), so it can never be true before that
     import resolves even once the data itself is cached. */
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  /* Facet OPTIONS, not raw values -- deduped through displaySchool() so a
     merged label (school-display.ts) appears once here rather than once per
     raw spelling/abbreviation it covers. buildParams() in SearchControl.tsx
     is what expands a picked label back to every raw value it needs to
     filter by. */
  const [schools, setSchools] = useState<string[]>(
    papersCache ? Array.from(new Set(papersCache.map((p) => displaySchool(p.school)))).filter(isRealSchoolLabel).sort() : []
  );
  const papersFuse = useRef<Fuse<PaperHit> | null>(null);
  /** The list papersFuse was built from, so a list that grew since is noticed. */
  const builtFrom = useRef<PaperHit[] | null>(null);
  const searchByNameRef = useRef<typeof SearchByName | null>(null);
  const building = useRef(false);

  const buildFuseIndexes = useCallback(async () => {
    const [FuseCtor, byName] = await Promise.all([loadFuseCtor(), loadSearchByName()]);
    searchByNameRef.current = byName;
    /* board/exam_type/year were not searchable at all, so "ICSE 2024" and
       "prelim" matched nothing however many such papers existed. */
    builtFrom.current = papersCache;
    papersFuse.current = new FuseCtor(papersCache ?? [], {
      includeScore: true,
      threshold: 0.35,
      minMatchCharLength: 2,
      ignoreLocation: true,
      keys: [
        { name: 'school', weight: 3 },
        /* Typing the real, expanded school name (e.g. "Jamnabai Narsee")
           has to find a paper whose raw bank_papers.school is a fragment or
           abbreviation of it ("Jamanabai Historycivics") -- see
           school-display.ts. Fuse only matches string fields, so this adds
           the expanded name as extra searchable text on the same weight,
           without touching what the row itself displays. */
        {
          name: 'schoolDisplay',
          weight: 3,
          getFn: (p: PaperHit) => schoolSearchTerms(p.school).join(' '),
        },
        { name: 'title', weight: 2 },
        { name: 'subject', weight: 2 },
        { name: 'board', weight: 1 },
        { name: 'exam_type', weight: 1 },
        /* Fuse only matches strings; a numeric year would be read as no
           value at all, so this key would have matched nothing at all. */
        { name: 'year', weight: 1, getFn: (p: PaperHit) => (p.year ? String(p.year) : '') },
      ],
    });
  }, []);

  if ((teachersCache !== null && papersCache !== null) && !papersFuse.current && !building.current) {
    building.current = true;
    void buildFuseIndexes().then(() => {
      building.current = false;
      setReady(true);
    });
  }

  const ensureLoaded = useCallback(async () => {
    if (teachersCache !== null && papersCache !== null) {
      if (!pauseKnown) {
        // The paused list failed when the index was built: ask again now, and drop any paused teachers it names.
        try {
          const paused = await loadPausedSlugs();
          teachersCache = withoutPaused(teachersCache, paused);
          pauseKnown = true;
        } catch {
          /* still unknown: the next call tries again */
        }
      }
      if (!submittedKnown) {
        try {
          const rows = await loadSubmittedPapers();
          // Another search box may have added them while this one waited.
          if (!submittedKnown) {
            submittedKnown = true;
            if (rows.length > 0) papersCache = [...submittedPaperHits(rows), ...papersCache];
          }
        } catch {
          /* still unknown: the next call tries again */
        }
      }
      if (!papersFuse.current || builtFrom.current !== papersCache) await buildFuseIndexes();
      setReady(true);
      return;
    }
    setLoadFailed(false);
    if (!loadPromise) loadPromise = loadIndex();
    try {
      await loadPromise;
    } catch {
      // Forget the failed attempt so the next call (the Try again button) really retries.
      loadPromise = null;
      setLoadFailed(true);
      return;
    }
    await buildFuseIndexes();
    setSchools(Array.from(new Set((papersCache ?? []).map((p) => displaySchool(p.school)))).filter(isRealSchoolLabel).sort());
    setReady(true);
  }, [buildFuseIndexes]);

  const search = useCallback((query: string): SearchGroups => {
    const q = query.trim();
    if (!q || q.length < 2 || !papersFuse.current) {
      return { teachers: [], papers: [], teachersTotal: 0, papersTotal: 0 };
    }

    /* Teachers: the SAME facet extraction Browse.tsx's own results page runs
       on this exact `q` (extractFiltersFromQuery) and the SAME predicate
       Browse filters Shikshaqmine records with (filterShikshaqRecords,
       moved to teacher-facet-match.ts) -- so a multi-facet query like "maths
       class 10 salt lake" or "cbse 12 chemistry" is decided by one function
       used in both places, instead of this overlay's own whole-string Fuse
       match (over name/subjects/location) scoring it near zero the same way
       the papers overlay used to. A query with no recognisable facet at all
       (a teacher's actual name, or plain gibberish) falls through to
       searchByName -- the exact name-only fuzzy matcher Browse's own
       name-search path calls, not a separate Fuse index, so a name query's
       count agrees with Browse too. */
    const extracted = extractFiltersFromQuery(q);
    const teacherResults = hasTeacherFacets(extracted)
      ? (() => {
          const cache = teachersCache ?? [];
          const effectiveFilters = fillFilterStateDefaults(extracted);
          const records = cache.map((t, i) => ({ ...(t.shikshaq ?? {}), __idx: i }));
          const matchedIdx = new Set(filterShikshaqRecords(records, effectiveFilters).map((r) => r.__idx as number));
          const matched = cache.filter((_, i) => matchedIdx.has(i));
          // As on the list: a teacher with exactly the name typed comes first ("Sanskriti" is not "Sanskrit").
          const named = searchByNameRef.current?.teachersNamed(cache, q) ?? [];
          return named.length > 0 ? [...named, ...matched.filter((t) => !named.includes(t))] : matched;
        })()
      : (searchByNameRef.current?.searchByName(teachersCache ?? [], q) ?? []);

    /* Papers: try facets first ("12 math cbse" -> class 12 + Maths + CBSE,
       matched as three separate columns) before falling back to Fuse's plain
       fuzzy match on the whole string. Fuse alone never worked for a combined
       query -- no single title/school/subject/board field ever contains "12
       math cbse" verbatim, at any edit distance Fuse's threshold accepts, so
       a casual multi-facet query always scored 0 papers. See
       src/lib/paper-query.ts for why. A query with no recognisable facet at
       all (a school name, a typo) still goes through Fuse exactly as before,
       so the fallback experience is unchanged -- but only when no paper has
       the words as typed, which is what the results page looks for: the count
       here and the list after Enter are the same papers. */
    const parsedPaperQuery = parsePaperQuery(q);
    const inWords = paperQueryHasFacets(parsedPaperQuery) ? [] : (papersCache ?? []).filter((p) => paperTextMatches(q, p));
    const paperResults = paperQueryHasFacets(parsedPaperQuery)
      ? (papersCache ?? []).filter((p) => paperMatchesParsedQuery(p, parsedPaperQuery))
      : inWords.length > 0
        ? inWords
        : papersFuse.current.search(q).map((r) => r.item);

    return {
      teachers: teacherResults.slice(0, RESULT_LIMIT),
      papers: paperResults.slice(0, RESULT_LIMIT),
      teachersTotal: teacherResults.length,
      papersTotal: paperResults.length,
    };
  }, []);

  // Resting-state suggestions — shown before the user has typed anything.
  // Both flavors reuse data already fetched for the index rather than a
  // separate query: `is_featured` is the same column Browse.tsx's "Featured
  // teachers" shelf reads (real, human-curated, not derived from search
  // activity), and papersCache is already ordered newest-year-first, so its
  // head is "recently relevant" papers with no extra sorting needed.
  /* Curated first, but never an empty shelf while real teachers exist. No row
     in this database has `is_featured` set, so the strict filter returned
     nothing and the resting control showed papers with no teachers beside
     them — telling you less than typing one letter did. The fallback is still
     real data off the same cache, just uncurated, so nothing is fabricated. */
  const featuredTeachers = useMemo(
    () => {
      const all = teachersCache ?? [];
      const curated = all.filter((t) => t.is_featured);
      return (curated.length > 0 ? curated : all).slice(0, SUGGEST_LIMIT);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready]
  );
  const recentPapers = useMemo(
    () => (papersCache ?? []).slice(0, SUGGEST_LIMIT),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready]
  );

  return { ensureLoaded, search, ready, loadFailed, schools, featuredTeachers, recentPapers };
}
