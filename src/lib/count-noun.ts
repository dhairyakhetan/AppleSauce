/* "1 question", "2 questions": the number with its noun in the right form.
   Pass `many` for nouns that do not just add an s. */
export function countNoun(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
