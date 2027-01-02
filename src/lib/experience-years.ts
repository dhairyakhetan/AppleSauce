/** A listing's start year is a calendar year; under this it can only be a number of years. */
const MOST_YEARS = 70;

/**
 * "2016" / 2016 -> years of experience vs. the current year. Null when unparseable or nonsensical.
 *
 * The application form asked for "Years of experience, e.g. 12" and saved the answer in the start-year column, so a few
 * listings hold "12". That is read as the 12 years it means, not as the year 12 (which made it 2,014 years of experience
 * in the filter and the sort). The card, the profile, the filter and the sort all read this one function.
 */
export function deriveExperienceYears(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const typed = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
  if (!typed || isNaN(typed) || typed < 0) return null;
  if (typed <= MOST_YEARS) return typed;
  const years = new Date().getFullYear() - typed;
  return years > 0 && years < 80 ? years : null;
}
