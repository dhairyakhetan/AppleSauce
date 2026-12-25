import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { setAuthIntent } from '@/lib/auth-intent';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Clock, Trash2, Sparkles, CheckCircle2, Star, X } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { saveAuthRedirect } from '@/utils/authRedirect';
import { ReviewCard, type ReviewCardData } from '@/components/reviews/review-card';
import { WriteReviewSheet } from '@/components/reviews/write-review-sheet';
import { ListLoading, ListError } from '@/components/ui/list-states';
import { loadGate } from '@/lib/verifier-papers';
import { reviewAverage, useTeacherReviews, type TeacherReview } from '@/lib/teacher-reviews';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type Comment = TeacherReview;

interface TeacherCommentsProps {
  teacherId: string;
  /** Primary subject, so review cards pick up the same subject tint as the rest of the page. */
  subject?: string | null;
  /** Teacher's slug — used only to check whether this device has a recorded
      WhatsApp contact with them (pages.md §"Reviews": the write-review
      button is gated on a recorded contact). */
  teacherSlug?: string | null;
  /** Handoff AU-004a: the review hero (variant E) names the teacher and their
      subject/area. Optional — auth-intent.ts falls back to the default hero
      rather than render one with a blank in it. */
  teacherName?: string | null;
  area?: string | null;
}

function getCommentAuthorName(comment: Comment): string {
  if (comment.is_anonymous) return 'Anonymous';
  if (comment.profiles?.full_name) return comment.profiles.full_name;
  return 'Anonymous';
}

function getCommentAuthorInfo(comment: Comment): string {
  if (comment.is_anonymous) return '';
  if (comment.profiles?.role === 'guardian') return 'Guardian';
  if (comment.profiles?.role === 'student') {
    const parts: string[] = [];
    if (comment.profiles.school_college) parts.push(comment.profiles.school_college);
    if (comment.profiles.grade) parts.push(`Grade ${comment.profiles.grade}`);
    return parts.join(' • ');
  }
  return '';
}

function getCommentInitials(comment: Comment): string {
  if (comment.is_anonymous) return 'A';
  if (comment.profiles?.full_name) {
    const names = comment.profiles.full_name.split(' ');
    if (names.length >= 2) return (names[0][0] + names[names.length - 1][0]).toUpperCase();
    return names[0][0].toUpperCase();
  }
  return 'U';
}

export function TeacherComments({ teacherId, subject, teacherSlug, teacherName, area }: TeacherCommentsProps) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  /* The words under the post form (a failed post, a failed delete). Kept apart
     from the list's own load error, which replaces the list: a failed post must
     not blank the reviews that did load. */
  const [postError, setPostError] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  /* Which review the confirm dialog is asking about. micro-06-non-negotiables
     rule 4 forbids a browser alert for a confirmation; window.confirm is also
     unstyled, unbranded, and on iOS says "localhost says". */
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [visibleCommentsCount, setVisibleCommentsCount] = useState(5);
  const [writeSheetOpen, setWriteSheetOpen] = useState(false);
  // Success moment (task #4) — LOUD is permitted here, it's an arrival not a
  // comparison. Distinguishes the immediate-post case from the anonymous
  // approval-queue case, since those are genuinely different outcomes.
  const [justSubmitted, setJustSubmitted] = useState<'approved' | 'pending' | null>(null);
  /* Owner call: writing a review no longer requires having messaged the
     teacher on WhatsApp first. That gate (a `hasContactedTeacher` check
     that disabled the button, explained itself in a line above it, and
     re-read on window focus so returning from the WhatsApp hand-off
     unlocked it) is gone — it is not compulsory to have contacted someone
     to have something to say about them, and the approval queue already
     handles quality. Sign-in is still required; that check stays below. */

  /* The reviews come from one shared read (src/lib/teacher-reviews.ts), keyed
     on the person's id rather than the sign-in object, so a token refresh does
     not bring the spinner back. The profile page reads the same query for its
     search-engine markup. */
  const reviewsQuery = useTeacherReviews(teacherId, user?.id);
  const gate = loadGate(reviewsQuery);
  const loading = gate === 'loading';
  const listError = gate === 'error';
  const comments: Comment[] = reviewsQuery.data ?? [];

  async function handleSubmit(comment: string, isAnonymous: boolean, rating: number | null): Promise<boolean> {
    if (!user || !comment.trim()) return false;

    try {
      setSubmitting(true);
      setPostError(null);

      // Only require approval for anonymous comments. Non-anonymous comments
      // are approved immediately.
      const approved = !isAnonymous;

      const { error } = await supabase.from('teacher_comments').insert({
        teacher_id: teacherId,
        user_id: user.id,
        comment: comment.trim(),
        is_anonymous: isAnonymous,
        // Null when nobody picked a star. Stored as null rather than 0 so the
        // average counts only ratings people actually chose.
        rating,
        approved,
      });

      if (error) throw error;

      setWriteSheetOpen(false);
      setJustSubmitted(approved ? 'approved' : 'pending');
      await reviewsQuery.refetch();
      setVisibleCommentsCount(5);
      return true;
    } catch (err: any) {
      if (import.meta.env.DEV) {
        console.error('Error submitting comment:', err);
      }
      setPostError(err.message || 'Failed to submit review');
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!user) return;
    setPendingDeleteId(null);

    try {
      setDeletingCommentId(commentId);
      setPostError(null);

      const { error } = await supabase
        .from('teacher_comments')
        .delete()
        .eq('id', commentId)
        .eq('user_id', user.id); // Extra safety check

      if (error) throw error;

      toast.success('Review deleted successfully');
      await reviewsQuery.refetch();
    } catch (err: any) {
      if (import.meta.env.DEV) {
        console.error('Error deleting comment:', err);
      }
      toast.error(err.message || 'Failed to delete review');
    } finally {
      setDeletingCommentId(null);
    }
  }

  const handleWriteReviewClick = () => {
    if (!user) {
      // Handoff AU-004a: variant E's hero.
      setAuthIntent({
        kind: 'review',
        teacherName: teacherName ?? '',
        subject: subject ?? '',
        area: area ?? '',
      });
      saveAuthRedirect(location.pathname);
      navigate(`/auth?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }
    setPostError(null);
    setWriteSheetOpen(true);
  };

  const visibleComments = comments.slice(0, visibleCommentsCount);
  const cards: ReviewCardData[] = visibleComments.map((comment) => ({
    id: comment.id,
    quote: comment.comment,
    subject: subject || null,
    className: null,
    gain: null,
    initial: getCommentInitials(comment),
    who: [getCommentAuthorName(comment), getCommentAuthorInfo(comment)].filter(Boolean).join(' · '),
    when: formatDistanceToNow(new Date(comment.created_at), { addSuffix: true }),
    rating: comment.rating,
  }));

  /* The average is over rated reviews only, so it never counts the 377 older
     reviews that were written before ratings existed as if they were silence
     or as if they were five stars. Below three ratings there is no average
     shown: one person's opinion rendered as "5.0" reads like a track record
     and is not one. */
  const { rated: ratedCount, average } = reviewAverage(comments);

  return (
    <div className="min-w-0">
      {/* Handoff P-010: heading 18px/800/-0.03em/text-brand-deep (was
          27px/900 mobile, 46px desktop, text-foreground — this section now
          lives inside its own orange-tinted BentoPanel, so it takes that
          panel's heading scale, not the page's section-break scale).
          ⚠ Ratings kept per owner direction — the changelog's "no rating
          column" premise predates this feature; only restyled, not removed. */}
      <div className="mb-[16px] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-[18px] font-extrabold tracking-[-0.03em] text-brand-deep">
            Reviews
          </h2>
          <span className="tabular-nums text-warm-meta">({comments.length})</span>
          {average !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[13px] font-bold text-brand-deep">
              <Star className="h-[13px] w-[13px] fill-current" aria-hidden="true" />
              <span className="tabular-nums">{average.toFixed(1)}</span>
              <span className="font-semibold text-warm-meta">
                ({ratedCount} rating{ratedCount === 1 ? '' : 's'})
              </span>
            </span>
          )}
        </div>
        <Button
          size={44}
          className="rounded-full bg-brand text-[14px] font-bold text-brand-foreground hover:bg-brand-hover"
          onClick={handleWriteReviewClick}
        >
          Add your review
        </Button>
      </div>

      {/* The gate notice that stood here ("Message the teacher on WhatsApp
          first, then you can leave a review") is gone with the gate — see
          the note where `contacted` used to be defined. */}

      {/* Post-submission success — LOUD moment (task #4). Anonymous reviews go to
          an approval queue, which is a genuinely different outcome from an
          immediately-live review, so it gets its own copy rather than one
          generic "thanks" message. */}
      {justSubmitted && (
        <div
          role="status"
          className="sticker sticker-rotate-sm outline-offset-shadow relative mb-8 flex items-start gap-3 rounded-2xl bg-brand-subtle p-6"
        >
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground">
            {justSubmitted === 'approved' ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Clock className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold tracking-tight text-brand-deep">
              {justSubmitted === 'approved' ? 'Posted! Thanks for sharing.' : 'Sent for approval'}
            </p>
            <p className="mt-1 text-sm text-warm-prose">
              {justSubmitted === 'approved'
                ? 'Your review is live for other parents and students to see.'
                : "Anonymous reviews are checked by our team first. Yours will appear here once it's approved."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setJustSubmitted(null)}
            aria-label="Dismiss"
            className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-brand-deep/70 transition-colors duration-150 before:absolute before:-inset-1 before:content-[''] hover:bg-brand/10 hover:text-brand-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {!user && (
        // Signals the sign-in requirement up front rather than gating on click
        // (task #2).
        <p className="mb-6 text-sm text-muted-foreground">
          <Button
            variant="link"
            className="h-auto min-h-11 px-1 py-0 text-foreground underline"
            onClick={handleWriteReviewClick}
          >
            Sign in
          </Button>{' '}
          to leave a review
        </p>
      )}

      {/* Comments List — all five list states (design.md §3), via the shared
          ui/list-states component so this list can't quietly ship fewer than
          five. Loading/error use the shared shell; empty stays the richer
          sticker moment below (VISUAL_DIRECTION §4 names it a LOUD moment). */}
      {loading ? (
        <ListLoading count={3} media={0} lines={3} className="grid-flow-col auto-cols-[16rem] overflow-x-hidden" />
      ) : listError ? (
        <ListError onRetry={() => reviewsQuery.refetch()} />
      ) : comments.length === 0 ? (
        /* The house empty-state shape (design.md §3, the same shell ListEmpty
           and ListOverFiltered use), not a bespoke card. This was a tilted
           `sticker` with an offset shadow sitting inside the reviews panel —
           a rotated white card on a tinted card, carrying two effects the flat
           pass (S-002/H-021) removed everywhere else on the page. It is still
           the page's loudest empty state; it is just loud in this product's
           language now. */
        <div className="flex flex-col items-start gap-4 rounded-2xl bg-card p-6">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-subtle">
            <Sparkles className="h-6 w-6 text-brand-deep" aria-hidden="true" />
          </span>
          <div>
            <p className="font-display text-[19px] font-extrabold tracking-[-0.03em] text-foreground">
              No reviews yet
            </p>
            <p className="mt-1.5 max-w-[38ch] text-[14px] leading-[1.55] text-warm-secondary">
              Be the first parent or student to share how it went.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile: vertical stack, top to bottom (bug fix, mobile QA — was
              a horizontal scroll rail, which buried later reviews behind a
              swipe nobody was told to make). Desktop: fanned overlapping
              stack (C7 / C-062) — −22px overlap approximated with allowed
              spacing steps, see review-card.tsx. */}
          {/* One grid, one render. This used to mount EVERY review twice — a
              `fan` copy hidden below md and a flat copy hidden above it — so
              the DOM carried double the cards on every profile. The fan itself
              is gone too: rotated, -22px-overlapped cards with unclamped text
              were hard to read and looked like a stack of loose paper rather
              than reviews. Straight cards in a grid, same card shell. */}
          {/* Grid up to md (stacked mobile, 2-up tablet); a horizontal
              scroll-snap carousel from lg — "carousel instead of a grid" —
              rather than a 3-up grid that just got taller with more reviews. */}
          <div className="stagger-children grid grid-cols-1 gap-3 pb-4 pt-2 md:grid-cols-2 md:pb-8 md:pt-0 lg:flex lg:snap-x lg:snap-mandatory lg:gap-4 lg:overflow-x-auto lg:pb-2 lg:scrollbar-hide">
            {cards.map((card, i) => (
              /* No teacherImageUrl/teacherName here (unlike ReviewCard's other
                 callers) — this list lives ON the teacher's own profile, so
                 every card repeating that same teacher's face/name back at
                 them said nothing a visitor didn't already know from the
                 page they're on. Falls back to the reviewer's own initials,
                 which is what "who wrote this" actually needs. */
              <ReviewCard
                key={card.id}
                review={card}
                index={i}
                fullWidth
                className="lg:w-[320px] lg:flex-none lg:snap-start"
              />
            ))}
          </div>

          {/* Delete affordance for the visitor's own review — retained control
              the mockup doesn't picture but the app needs (brief "keep
              functionality"). Kept as a plain list under the cards rather than
              inline on the card, since ReviewCard's shape has no room for it. */}
          {user && visibleComments.some((c) => c.user_id === user.id) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {visibleComments
                .filter((c) => c.user_id === user.id)
                .map((c) => (
                  <div key={c.id} className="flex items-center gap-2 rounded-full bg-muted px-3 py-1.5 text-xs text-warm-meta">
                    {!c.approved && (
                      <span className="inline-flex items-center gap-1 text-warm-meta">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Pending approval
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(c.id)}
                      disabled={deletingCommentId === c.id}
                      className="relative inline-flex items-center gap-1 rounded-sm font-semibold text-destructive transition-colors duration-150 before:absolute before:-inset-x-2 before:-inset-y-3.5 before:content-[''] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Delete your review
                    </button>
                  </div>
                ))}
            </div>
          )}

          {comments.length > visibleCommentsCount && (
            <div className="mt-4 flex justify-center">
              <Button variant="muted" size={44} onClick={() => setVisibleCommentsCount((prev) => prev + 5)}>
                {`Load more reviews (${comments.length - visibleCommentsCount} remaining)`}
              </Button>
            </div>
          )}
        </>
      )}

      <WriteReviewSheet
        open={writeSheetOpen}
        onOpenChange={setWriteSheetOpen}
        submitting={submitting}
        error={postError}
        onSubmit={handleSubmit}
      />

      {/* In-design confirm, replacing window.confirm. Rule 4 of
          micro-06-non-negotiables rules out a browser alert, and beyond the
          rule this one is worth having: window.confirm renders unstyled, blocks
          the whole tab, and on iOS Safari prefixes the message with the site's
          hostname — so a user deleting their own review was reading
          "localhost says" over a bone-and-orange page. */}
      <AlertDialog open={pendingDeleteId !== null} onOpenChange={(o) => !o && setPendingDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this review?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears from the teacher&rsquo;s profile straight away. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingDeleteId && handleDeleteComment(pendingDeleteId)}
            >
              Delete review
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
