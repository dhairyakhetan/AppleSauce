import { describe, expect, it } from 'vitest';
import { plainSignUpError, SIGNUP_MESSAGES } from './signup-errors';

describe('plainSignUpError', () => {
  it('says plainly that the email is already registered', () => {
    expect(plainSignUpError({ message: 'User already registered' })).toBe(SIGNUP_MESSAGES.alreadyRegistered);
    expect(plainSignUpError({ code: 'user_already_exists', message: 'x' })).toBe(SIGNUP_MESSAGES.alreadyRegistered);
  });

  it('says plainly that the password is too weak', () => {
    expect(plainSignUpError({ message: 'Password should be at least 6 characters.' })).toBe(SIGNUP_MESSAGES.weakPassword);
    expect(plainSignUpError({ code: 'weak_password', message: 'Password is known to be weak' })).toBe(SIGNUP_MESSAGES.weakPassword);
  });

  it('says plainly that the email address is not right', () => {
    expect(plainSignUpError({ message: 'Unable to validate email address: invalid format' })).toBe(SIGNUP_MESSAGES.badEmail);
    expect(plainSignUpError({ code: 'email_address_invalid', message: 'Email address "a@b" is invalid' })).toBe(SIGNUP_MESSAGES.badEmail);
  });

  it('says plainly that there were too many tries', () => {
    expect(plainSignUpError({ status: 429, message: 'email rate limit exceeded' })).toBe(SIGNUP_MESSAGES.tooManyTries);
    expect(plainSignUpError({ code: 'over_request_rate_limit' })).toBe(SIGNUP_MESSAGES.tooManyTries);
  });

  it('says plainly that there is no connection', () => {
    expect(plainSignUpError({ message: 'Failed to fetch' })).toBe(SIGNUP_MESSAGES.noConnection);
    expect(plainSignUpError({ status: 0, message: 'AuthRetryableFetchError' })).toBe(SIGNUP_MESSAGES.noConnection);
    expect(plainSignUpError({ message: 'Load failed' })).toBe(SIGNUP_MESSAGES.noConnection);
  });

  it('says plainly when the confirmation email could not be sent', () => {
    expect(plainSignUpError({ status: 500, message: 'Error sending confirmation email' })).toBe(SIGNUP_MESSAGES.emailNotSent);
    expect(plainSignUpError({ code: 'unexpected_failure' })).toBe(SIGNUP_MESSAGES.emailNotSent);
  });

  it('keeps a sentence we already wrote, unchanged', () => {
    for (const m of Object.values(SIGNUP_MESSAGES)) expect(plainSignUpError({ message: m })).toBe(m);
  });

  it('never shows an unknown raw error, only the plain fallback', () => {
    expect(plainSignUpError({ message: 'duplicate key value violates unique constraint "profiles_pkey"' })).toBe(SIGNUP_MESSAGES.fallback);
    expect(plainSignUpError({ message: '' })).toBe(SIGNUP_MESSAGES.fallback);
    expect(plainSignUpError(null)).toBe(SIGNUP_MESSAGES.fallback);
    expect(plainSignUpError(undefined)).toBe(SIGNUP_MESSAGES.fallback);
  });

  it('uses no em or en dashes', () => {
    for (const m of Object.values(SIGNUP_MESSAGES)) expect(m).not.toMatch(/[\u2013\u2014]/);
  });
});
