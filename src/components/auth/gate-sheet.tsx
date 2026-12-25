import { toast } from 'sonner';
import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, GraduationCap } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetGrabHandle, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/lib/auth-context";
import { saveAuthRedirect } from "@/utils/authRedirect";
import { runningInAppBrowser } from "@/lib/in-app-browser";
import { getSubjectPalette } from "@/lib/subject-palette";
import { recordGateShown, recordGateSignInClicked, recordPaperTutorLinkClicked } from "@/lib/paper-funnel";

/* Redesign F3 (components.md §4, design.md §6.5), restyled to Handoff O-005.

   Papers flavour of the sign-in gate — the same shape as
   src/components/ContactGateSheet.tsx (the canonical teacher-gate
   implementation), with the object being unlocked drawn as a 52x40 paper
   cover instead of an avatar. The two intentionally share the same
   structure: handle -> object -> heading -> support line -> Google button
   -> "Other ways to sign in" -> footnote. This sheet only ever offers
   sign-in actions (rule 5) — no "not now" escape beyond the sheet's own
   close X / swipe-to-dismiss.

   Remembers the intent (via saveAuthRedirect — the same mechanism
   PaperReader / TeacherProfile already use) and replays it after sign-in:
   the caller passes `redirectTo`, this sheet stashes it in localStorage
   before handing off to /auth, and Auth.tsx's existing
   getAuthRedirect()/clearAuthRedirect() flow lands the user back on the
   exact paper they asked for. Never fetches anything gated before auth
   completes. */
export interface GateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where to land the user after a successful sign-in. */
  redirectTo: string;
  flavor: "papers";
  /** Handoff O-005 rule 4: names the specific paper, not a generic prompt. */
  paperTitle?: string | null;
  paperSubject?: string | null;
  /** The page's own teachers route for this paper's subject. When given (with
   *  a subject), a quiet "Find a {subject} teacher" link sits under the sign-in
   *  buttons, so a parent who is not ready to sign in still has a way to a
   *  teacher. Signing in before messaging a teacher is unchanged. */
  tutorHref?: string | null;
}

function GateSheet({ open, onOpenChange, redirectTo, paperTitle, paperSubject, tutorHref }: GateSheetProps) {
  const navigate = useNavigate();
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = React.useState(false);
  // Google turns sign-in away inside Instagram's and Facebook's own browsers: there, go to the sign-in page, which says so.
  const inApp = runningInAppBrowser();
  const palette = paperSubject ? getSubjectPalette(paperSubject) : null;

  /* "Gate shown" counts a visitor meeting the sheet once, not every time they
     close and reopen it, so the drop-off sum is people, not taps. */
  const shownRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !shownRef.current) {
      shownRef.current = true;
      recordGateShown(paperSubject);
    }
  }, [open, paperSubject]);

  /* O-005 says "the sheet writes the auth intent before it navigates". It is
     written by PaperReader instead, at the point it opens this sheet, and
     deliberately not duplicated here: the paper intent needs title, board,
     school and subject slug (AU-004a), and this sheet is only given title and
     subject. A partial write here would fail auth-intent.ts's validation and
     knock the hero back to the default — worse than not writing at all. */
  const goAuth = () => {
    recordGateSignInClicked(paperSubject);
    saveAuthRedirect(redirectTo);
    navigate("/auth");
  };

  const handleGoogle = async () => {
    recordGateSignInClicked(paperSubject);
    saveAuthRedirect(redirectTo);
    setBusy(true);
    try {
      await signInWithGoogle();
      // signInWithGoogle redirects the browser via Supabase OAuth; on return,
      // Auth.tsx reads getAuthRedirect() and lands the user on `redirectTo`.
    } catch {
      setBusy(false);
      toast.error('Google sign-in did not start. Try again, or use your email.');
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="border-0 px-5 pb-[26px]">
        <SheetGrabHandle />

        {paperTitle ? (
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-[52px] flex-none items-center justify-center rounded-[6px]"
              style={{ backgroundColor: palette?.tint ?? "hsl(var(--muted))" }}
            >
              <FileText className="h-4 w-4" style={{ color: palette?.text }} aria-hidden="true" />
            </div>
            <div className="min-w-0 text-[14px] font-bold leading-[1.3] text-foreground">{paperTitle}</div>
          </div>
        ) : null}

        <SheetTitle className={`${paperTitle ? 'mt-[18px]' : ''} font-display text-[26px] font-normal leading-[1.1] tracking-[-0.045em] text-foreground`}>
          Sign in to <b className="font-extrabold">open {paperTitle || 'this paper'}</b>.
        </SheetTitle>
        <SheetDescription className="mt-2.5 text-[15px] leading-[1.55] text-warm-prose">
          {inApp ? 'Free, and it takes a minute.' : 'One tap with Google. Free, and it takes one tap to keep reading.'}
        </SheetDescription>

        <button
          type="button"
          disabled={busy}
          onClick={inApp ? goAuth : handleGoogle}
          className="mt-5 flex h-14 w-full items-center justify-center gap-2.5 rounded-[18px] bg-panel text-[16px] font-extrabold text-background transition-transform duration-tap active:scale-press-card disabled:opacity-disabled focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {inApp ? 'Continue to sign in' : busy ? 'Signing in…' : 'Continue with Google'}
        </button>
        {/* copy.md's second option is "Use a phone number" — the app has no
            phone-auth flow implemented (Auth.tsx offers Google and
            email/password only), so this routes to the real /auth entry
            point rather than promising a flow that does not exist. */}
        {inApp ? null : (
          <button
            type="button"
            onClick={goAuth}
            className="mt-2 flex h-11 w-full items-center justify-center rounded-[10px] text-[14px] font-semibold text-warm-prose focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Other ways to sign in
          </button>
        )}
        {tutorHref && paperSubject ? (
          <Link
            to={tutorHref}
            onClick={() => recordPaperTutorLinkClicked(paperSubject, "gate")}
            className="mt-0.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] text-[14px] font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <GraduationCap className="h-4 w-4 flex-none" strokeWidth={2} aria-hidden="true" />
            Find {/^[aeiou]/i.test(paperSubject) ? 'an' : 'a'} {paperSubject} teacher
          </Link>
        ) : null}

        <p className="mt-1.5 text-center text-[12px] text-warm-label">
          Papers belong to the schools that set them. Reading only, no downloads.
        </p>
      </SheetContent>
    </Sheet>
  );
}

export { GateSheet };
