/** The exam kind as a person should read it: nothing for a blank or "Unknown" value (site-wide audit B3 — cards said
 *  "Maths: Unknown" and "Unknown · 54 questions"). */
export function examLabel(examType: string | null | undefined): string {
  const t = String(examType ?? '').trim();
  return /^(unknown|year-unknown|n\/a|none)$/i.test(t) ? '' : t;
}
