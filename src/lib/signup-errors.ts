/* What a person is told when creating an account fails.

   The sign-in provider's own sentences ("Password should be at least 6
   characters", "Failed to fetch") are written for developers. This turns a
   failure into one plain sentence, and anything it does not recognise into a
   plain fallback rather than the raw text. */

export const SIGNUP_MESSAGES = {
  alreadyRegistered: 'An account with this email already exists. Please sign in instead.',
  weakPassword: 'That password is too easy to guess. Please choose a longer, less common one.',
  badEmail: 'That email address does not look right. Please check it and try again.',
  tooManyTries: 'Too many sign-up attempts right now. Please wait a few minutes, or use Continue with Google.',
  noConnection: 'We could not reach Shikshaq. Please check your internet connection and try again.',
  emailNotSent: "We couldn't send your confirmation email right now. Please use Continue with Google, or try again later.",
  fallback: 'We could not create your account. Please try again.',
} as const;

export interface SignUpFailure {
  message?: string | null;
  status?: number | null;
  code?: string | null;
}

const KNOWN = new Set<string>(Object.values(SIGNUP_MESSAGES));
// The Google variant of "already exists" is built in auth-context and is already plain.
const GOOGLE_EXISTS = 'An account with this email already exists. Please use Google sign-in or use a different email.';

/** Pure: one plain sentence for a failed sign-up. Plain sentences we wrote ourselves pass through. */
export function plainSignUpError(failure: SignUpFailure | null | undefined): string {
  const message = (failure?.message ?? '').trim();
  const code = failure?.code ?? '';
  const status = failure?.status ?? null;

  if (KNOWN.has(message) || message === GOOGLE_EXISTS) return message;

  if (code === 'user_already_exists' || code === 'email_exists' || /already (registered|exists)/i.test(message)) {
    return SIGNUP_MESSAGES.alreadyRegistered;
  }
  if (code === 'weak_password' || /password.*(weak|short|at least|too|characters|easy)/i.test(message)) {
    return SIGNUP_MESSAGES.weakPassword;
  }
  if (
    code === 'email_address_invalid' ||
    code === 'validation_failed' ||
    /invalid.*email|email.*invalid|unable to validate email|valid email/i.test(message)
  ) {
    return SIGNUP_MESSAGES.badEmail;
  }
  if (
    status === 429 ||
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    /rate limit|too many/i.test(message)
  ) {
    return SIGNUP_MESSAGES.tooManyTries;
  }
  if (status === 0 || /failed to fetch|network|load failed|fetch failed|timed? ?out|offline/i.test(message)) {
    return SIGNUP_MESSAGES.noConnection;
  }
  // Seen on 2026-10-20: the confirmation email provider ran out of credits and rejected the send.
  if (code === 'unexpected_failure' || (status ?? 0) >= 500) return SIGNUP_MESSAGES.emailNotSent;
  return SIGNUP_MESSAGES.fallback;
}
