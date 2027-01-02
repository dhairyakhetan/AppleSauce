import type { FilterState } from '@/components/FilterPanel';
import { readSchoolParams, setSchoolParams } from '@/lib/school-params';
import { extractFiltersFromQuery, extractNameFromQuery } from '@/utils/searchKeywordExtractor';

/* How the Browse address, the typed search text and the filter panel combine
   into the filters a teacher request really uses.

   Pure on purpose: Browse used to work this out twice (once to fill the chips,
   once to run the fetch) and the two copies had drifted apart. Both now call
   resolveTeacherRequest / mergeTextAndPicked. */

type NamedSubject = { name: string; slug: string };

export const EMPTY_FILTERS: FilterState = {
  subjects: [],
  classes: [],
  boards: [],
  classSize: [],
  areas: [],
  modeOfTeaching: [],
  placeOfTeaching: [],
  minFees: null,
  maxFees: null,
  minExperience: null,
  schools: [],
  examTypes: [],
};

const ARRAY_GROUPS = [
  'subjects',
  'classes',
  'boards',
  'classSize',
  'areas',
  'modeOfTeaching',
  'placeOfTeaching',
  'schools',
  'examTypes',
] as const;

const parseArrayParam = (param: string | null): string[] => (param ? param.split(',').filter(Boolean) : []);
const parseIntParam = (param: string | null): number | null => {
  if (!param) return null;
  const n = parseInt(param);
  return Number.isNaN(n) ? null : n;
};

/** The filters the address itself carries (`filter_*`). */
export function parseFilterParams(sp: URLSearchParams): FilterState {
  return {
    subjects: parseArrayParam(sp.get('filter_subjects')),
    classes: parseArrayParam(sp.get('filter_classes')),
    boards: parseArrayParam(sp.get('filter_boards')),
    classSize: parseArrayParam(sp.get('filter_classSize')),
    areas: parseArrayParam(sp.get('filter_areas')),
    modeOfTeaching: parseArrayParam(sp.get('filter_modeOfTeaching')),
    placeOfTeaching: parseArrayParam(sp.get('filter_placeOfTeaching')),
    minFees: parseIntParam(sp.get('filter_minFees')),
    maxFees: parseIntParam(sp.get('filter_maxFees')),
    minExperience: sp.get('filter_experience') || null,
    schools: readSchoolParams(sp, null),
    examTypes: parseArrayParam(sp.get('filter_examTypes')),
  };
}

/** A copy of `base` with every `filter_*` key set to (or removed for) `f`. Other keys are untouched. */
export function filtersToParams(base: URLSearchParams, f: FilterState): URLSearchParams {
  const next = new URLSearchParams(base);
  const setList = (key: string, list: string[]) => {
    if (list.length > 0) next.set(key, list.join(','));
    else next.delete(key);
  };
  setList('filter_subjects', f.subjects);
  setList('filter_classes', f.classes);
  setList('filter_boards', f.boards);
  setList('filter_classSize', f.classSize);
  setList('filter_areas', f.areas);
  setList('filter_modeOfTeaching', f.modeOfTeaching);
  setList('filter_placeOfTeaching', f.placeOfTeaching);
  if (f.minFees != null) next.set('filter_minFees', f.minFees.toString());
  else next.delete('filter_minFees');
  if (f.maxFees != null) next.set('filter_maxFees', f.maxFees.toString());
  else next.delete('filter_maxFees');
  if (f.minExperience != null) next.set('filter_experience', f.minExperience);
  else next.delete('filter_experience');
  setSchoolParams(next, f.schools);
  setList('filter_examTypes', f.examTypes);
  return next;
}

/**
 * The text's filters and the picked ones, together. For each group: if the
 * person picked something in that group, theirs stand; otherwise what the text
 * says. (The picked ones used to be thrown away whenever there was any text.)
 */
export function mergeTextAndPicked(text: Partial<FilterState>, picked: FilterState): FilterState {
  const out: FilterState = { ...EMPTY_FILTERS };
  for (const g of ARRAY_GROUPS) out[g] = picked[g].length > 0 ? [...picked[g]] : [...(text[g] ?? [])];
  out.minFees = picked.minFees ?? text.minFees ?? null;
  out.maxFees = picked.maxFees ?? text.maxFees ?? null;
  out.minExperience = picked.minExperience ?? text.minExperience ?? null;
  return out;
}

/** The picks that did not simply come from the typed words. The page writes what it read in the words into the address, so
 *  a filter there is not always a choice somebody made. */
export function picksBeyondText(text: Partial<FilterState>, picked: FilterState): FilterState {
  const out: FilterState = { ...picked };
  for (const g of ARRAY_GROUPS) if (sortedList(picked[g]) === sortedList(text[g] ?? [])) out[g] = [];
  if (picked.minFees === (text.minFees ?? null)) out.minFees = null;
  if (picked.maxFees === (text.maxFees ?? null)) out.maxFees = null;
  if (picked.minExperience === (text.minExperience ?? null)) out.minExperience = null;
  return out;
}

/** What the typed words say. Empty for text under two letters. "ap" and "neet" are subjects, not names. */
export function extractTextFilters(query: string | null, subjects: NamedSubject[]): Partial<FilterState> {
  if (!query || query.trim().length < 2) return {};
  let extracted = extractFiltersFromQuery(query, subjects);
  const subjectOnlyQueries: Record<string, string> = { ap: 'AP', neet: 'NEET' };
  const subj = subjectOnlyQueries[query.trim().toLowerCase()];
  if (subj && !(extracted.subjects ?? []).includes(subj)) {
    extracted = { ...extracted, subjects: [...(extracted.subjects ?? []), subj] };
  }
  return extracted;
}

/** True when the text said anything at all about a filter. */
export function textHasFilters(text: Partial<FilterState>): boolean {
  return (
    ARRAY_GROUPS.some((g) => (text[g]?.length ?? 0) > 0) ||
    text.minFees != null ||
    text.maxFees != null ||
    text.minExperience != null
  );
}

/** The words left once the filters the text gave are taken out ("" when nothing is left). */
export function leftoverQueryText(query: string, text: Partial<FilterState>, subjects: NamedSubject[]): string {
  return extractNameFromQuery(query, text, subjects).trim();
}

function sortedList(list: string[]): string {
  return JSON.stringify([...list].sort());
}

/** Same filters, whatever order the chips were picked in. */
export function filtersEqual(a: FilterState, b: FilterState): boolean {
  return (
    ARRAY_GROUPS.every((g) => sortedList(a[g]) === sortedList(b[g])) &&
    a.minFees === b.minFees &&
    a.maxFees === b.maxFees &&
    a.minExperience === b.minExperience
  );
}

export function anyFilterOn(f: FilterState, includePapersFacets = true): boolean {
  const groups = includePapersFacets ? ARRAY_GROUPS : ARRAY_GROUPS.filter((g) => g !== 'schools' && g !== 'examTypes');
  return groups.some((g) => f[g].length > 0) || f.minFees != null || f.maxFees != null || f.minExperience != null;
}

export interface TeacherRequest {
  searchQuery: string | null;
  /** Text of two or more letters: filters are read out of it. */
  hasQuery: boolean;
  /** Three or more letters: also tried as a name. */
  isNameSearch: boolean;
  /** What the text said. */
  text: Partial<FilterState>;
  /** What the person picked: the panel and chips in the address, plus the subject / class quick-picks. */
  picked: FilterState;
  /** What the request really asks: the two together. */
  effective: FilterState;
  /** Any pick at all (including papers-only facets). */
  hasPicked: boolean;
  /** Any filter the teacher request acts on, after the text is read. */
  hasEffective: boolean;
  /** A `subject=` slug is in the address but the subject list has not arrived to name it. */
  waitingForSubjects: boolean;
  /** Same string for the same request, so a repeat can be told from a change. */
  key: string;
}

/**
 * Everything the teacher fetch needs to know, worked out from the address and
 * the subject list. The `sort` choice is deliberately not part of it: changing
 * only the sort re-orders what is already there.
 */
export function resolveTeacherRequest(sp: URLSearchParams, subjects: NamedSubject[]): TeacherRequest {
  const searchQuery = sp.get('q');
  const hasQuery = !!searchQuery && searchQuery.trim().length >= 2;
  const isNameSearch = !!searchQuery && searchQuery.trim().length >= 3;

  const url = parseFilterParams(sp);

  // The quick-pick Subject / Class dropdowns are separate address keys that count alongside the panel.
  const classParam = sp.get('class');
  const classes = Array.from(new Set([...url.classes, ...(classParam && classParam !== 'all' ? [classParam] : [])]));

  const subjectParam = sp.get('subject');
  let pickedSubjects = [...url.subjects];
  let waitingForSubjects = false;
  if (subjectParam && subjectParam !== 'all') {
    const named = subjects.find((s) => s.slug === subjectParam);
    if (named) {
      if (!pickedSubjects.includes(named.name)) pickedSubjects = [...pickedSubjects, named.name];
    } else if (subjects.length === 0) {
      waitingForSubjects = true;
    }
  }

  const picked: FilterState = { ...url, subjects: pickedSubjects, classes };
  const text = hasQuery ? extractTextFilters(searchQuery, subjects) : {};
  const effective = hasQuery ? mergeTextAndPicked(text, picked) : picked;

  const key = JSON.stringify({
    q: hasQuery ? searchQuery!.trim() : '',
    // The words are read against the subject list, so the list arriving can change what they mean.
    sl: hasQuery && subjects.length > 0,
    f: ARRAY_GROUPS.map((g) => [...effective[g]].sort()),
    n: [effective.minFees, effective.maxFees, effective.minExperience],
  });

  return {
    searchQuery,
    hasQuery,
    isNameSearch,
    text,
    picked,
    effective,
    hasPicked: anyFilterOn(picked),
    hasEffective: anyFilterOn(effective, false),
    waitingForSubjects,
    key,
  };
}
