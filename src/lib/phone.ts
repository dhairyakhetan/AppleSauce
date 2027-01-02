/**
 * An Indian mobile number typed any of the usual ways ("+91 98300 12345", "09830012345"), as its ten digits.
 *
 * The boxes used to keep the FIRST ten digits, so "+91 98300 12345" was saved as 9198300123: a stranger's number.
 * Eleven digits that start with 91 are kept whole, because the last digit is still to come; the length check then says so
 * instead of one digit being lost without a word.
 */
export function cleanIndianMobile(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length > 10) digits = digits.replace(/^0+/, '');
  if (digits.length > 11 && digits.startsWith('91')) digits = digits.slice(2).replace(/^0+/, '');
  if (digits.length === 11 && digits.startsWith('91')) return digits;
  return digits.slice(0, 10);
}

/** Ten digits, and the first one 6 to 9, as every Indian mobile number is. */
export function isIndianMobile(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}

/** What is wrong with a cleaned number, worded to follow the name of the box, or null when it is fine. */
export function mobileProblem(digits: string): string | null {
  if (digits.length !== 10) return 'must be exactly 10 digits';
  return isIndianMobile(digits) ? null : 'must start with 6, 7, 8 or 9';
}

/** Room for "+91 98300 12345" while it is typed or pasted; what is kept is always the digits above. */
export const MOBILE_INPUT_MAX = 18;
