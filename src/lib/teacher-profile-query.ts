import { queryOptions } from '@tanstack/react-query';
import { deriveExperienceYears } from '@/lib/experience-years';
import { getTeacherBySlug } from '@/lib/teachers';

export interface Teacher {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  bio: string | null;
  experience_years: number | null;
  location: string | null;
  is_verified: boolean;
  subjects: { name: string; slug: string } | null;
  subjects_text?: string | null;
  subjects_from_shikshaq?: string | null;
  classes?: string | null;
  classes_taught?: string | null;
  classes_taught_for_backend?: string | null;
  sir_maam?: string | null;
  area?: string | null;
  boards_taught?: string | null;
  class_size?: string | null;
  mode_of_teaching?: string | null;
  place_of_teaching?: string | null;
  location_v2?: string | null;
  students_home_areas?: string | null;
  tutors_home_areas?: string | null;
  expanded?: string | null;
  description?: string | null;
  qualifications_etc?: string | null;
  teaching_since?: string | null;
  review_1?: string | null;
  review_2?: string | null;
  review_3?: string | null;
  whatsapp_link?: string | null;
  min_fees?: number | null;
  max_fees?: number | null;
  /** The teacher paused their own listing: the page opens from a link, but says so and offers no message button. */
  is_paused?: boolean;
}

/** One teacher's page: the same question whether the page asks it, or lib/first-page.ts asks it before the page is drawn. */
export const teacherProfileQuery = (slug: string) =>
  queryOptions({
    queryKey: ['teacher-profile', slug],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Teacher | null> => {
      const { teacher: teacherData, shikshaqmine } = await getTeacherBySlug<any>(slug);
      if (!teacherData) return null;
      return {
        ...teacherData,
        experience_years: deriveExperienceYears(shikshaqmine?.teachingSinceRaw),
        sir_maam: shikshaqmine?.sirMaam ?? null,
        subjects_from_shikshaq: shikshaqmine?.subjectsFromShikshaq ?? null,
        classes_taught: shikshaqmine?.classesTaught ?? null,
        classes_taught_for_backend: shikshaqmine?.classesTaughtForBackend ?? null,
        area: shikshaqmine?.area ?? null,
        boards_taught: shikshaqmine?.boardsTaught ?? null,
        class_size: shikshaqmine?.classSize ?? null,
        mode_of_teaching: shikshaqmine?.modeOfTeaching ?? null,
        place_of_teaching: shikshaqmine?.placeOfTeaching ?? null,
        location_v2: shikshaqmine?.locationV2 ?? null,
        students_home_areas: shikshaqmine?.studentsHomeAreas ?? null,
        tutors_home_areas: shikshaqmine?.tutorsHomeAreas ?? null,
        expanded: shikshaqmine?.expanded ?? null,
        description: shikshaqmine?.description ?? null,
        qualifications_etc: shikshaqmine?.qualificationsEtc ?? null,
        teaching_since:
          shikshaqmine?.teachingSinceRaw != null && String(shikshaqmine.teachingSinceRaw).trim() !== ''
            ? String(shikshaqmine.teachingSinceRaw).trim()
            : null,
        review_1: shikshaqmine?.review1 ?? null,
        review_2: shikshaqmine?.review2 ?? null,
        review_3: shikshaqmine?.review3 ?? null,
        whatsapp_link: shikshaqmine?.whatsappLink ?? null,
        min_fees: shikshaqmine?.minFees ?? null,
        max_fees: shikshaqmine?.maxFees ?? null,
        is_paused: shikshaqmine?.isPaused ?? false,
      } as Teacher;
    },
  });
