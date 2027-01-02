import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/* One read of a teacher's reviews, shared by the reviews list and the page's
   search-engine markup. The profile page used to read teacher_comments for the
   markup and teacher_comments_public for the list: two requests for the same
   rows. Both now call useTeacherReviews with the same key, so react-query sends
   one. */

export interface TeacherReview {
  id: string;
  comment: string;
  rating: number | null;
  created_at: string;
  updated_at: string;
  user_id: string;
  is_anonymous: boolean;
  approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  profiles: {
    full_name: string | null;
    role: string | null;
    grade: string | null;
    avatar_url: string | null;
  } | null;
}

/** The name a review is signed with: the first name only, as the review form promises. Never the surname, never the school. */
export function reviewerFirstName(fullName: string | null | undefined): string | null {
  return fullName?.trim().split(/\s+/)[0] || null;
}

/** The signed-in person's id is part of the key: their own waiting reviews are in the answer. */
export const teacherReviewsKey = (teacherId: string, userId: string | null | undefined) =>
  ['teacher-reviews', teacherId, userId ?? null] as const;

export async function fetchTeacherReviews(teacherId: string, userId: string | null | undefined): Promise<TeacherReview[]> {
  // Approved reviews, plus this person's own waiting ones: the row-level rules
  // do the filtering. Reads go through teacher_comments_public, which hides
  // the author of an anonymous review from everyone except its author.
  const { data: commentsData, error: commentsError } = await supabase
    .from('teacher_comments_public')
    .select('id, comment, rating, created_at, updated_at, user_id, is_anonymous, approved')
    .eq('teacher_id', teacherId)
    .order('created_at', { ascending: false })
    .order('id');

  if (commentsError) throw commentsError;
  if (!commentsData || commentsData.length === 0) return [];

  const rows = commentsData
    .map((comment) => ({
      ...comment,
      approved: (comment as { approved?: boolean | null }).approved ?? true,
      approved_by: null as string | null,
      approved_at: null as string | null,
    }))
    .filter((comment) => comment.approved || (userId && comment.user_id === userId));

  /* The boolean filter is load-bearing: anonymous rows come back with a null
     user_id, and passing those into .in('id', …) sent the string "null" to
     PostgREST, which rejected the whole request. Anonymous rows have no profile
     to look up by design. */
  const userIds = [...new Set(rows.map((c) => c.user_id).filter(Boolean))];
  if (userIds.length === 0) return rows.map((comment) => ({ ...comment, profiles: null }));

  // public_profiles, never the profiles table, so no contact detail is read.
  const { data: profilesData, error: profilesError } = await supabase
    .from('public_profiles')
    .select('id, full_name, role, grade, avatar_url')
    .in('id', userIds);
  if (profilesError && import.meta.env.DEV) console.error('Profiles fetch error:', profilesError);

  const profilesMap = new Map((profilesData || []).map((profile) => [profile.id, profile]));
  return rows.map((comment) => ({ ...comment, profiles: profilesMap.get(comment.user_id) || null }));
}

export function useTeacherReviews(teacherId: string | undefined, userId: string | null | undefined) {
  return useQuery({
    queryKey: teacherReviewsKey(teacherId ?? '', userId),
    enabled: Boolean(teacherId),
    // Short, and refetched when the page opens again: the app-wide default keeps data for five minutes without asking.
    staleTime: 60 * 1000,
    refetchOnMount: true,
    queryFn: () => fetchTeacherReviews(teacherId as string, userId),
  });
}

/** Pure: the texts of approved reviews for the page's search-engine markup, newest first, at most `max`. */
export function reviewTextsForMarkup(reviews: readonly Pick<TeacherReview, 'comment' | 'approved' | 'created_at'>[], max = 20): string[] {
  return [...reviews]
    .filter((r) => r.approved && r.comment && r.comment.trim())
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, max)
    .map((r) => r.comment);
}

/** Pure: how many people rated, and their average to one place. The average needs three raters. */
export function reviewAverage(reviews: readonly Pick<TeacherReview, 'rating'>[]): { rated: number; average: number | null } {
  const rated = reviews.filter((c) => typeof c.rating === 'number' && c.rating > 0);
  const average =
    rated.length >= 3 ? Math.round((rated.reduce((sum, c) => sum + (c.rating ?? 0), 0) / rated.length) * 10) / 10 : null;
  return { rated: rated.length, average };
}
