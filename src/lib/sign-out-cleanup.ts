/* Things to forget when a person signs out.

   Staff screens keep a little in memory (answers waiting to be sent, a half
   typed request). auth-context.tsx used to import each of those files to clear
   them, which put the whole checker queue and the requests form into the code
   every visitor downloads first. Now each file says here how to clear itself when
   it is loaded; a file that was never loaded has nothing in memory to clear. */

const cleaners = new Set<() => void>();

/** Called once by a module that keeps something in memory for the signed-in person. */
export function onSignOut(clean: () => void): () => void {
  cleaners.add(clean);
  return () => { cleaners.delete(clean); };
}

/** Runs every cleaner; one that fails never stops the others. */
export function runSignOutCleaners(): void {
  for (const clean of cleaners) {
    try {
      clean();
    } catch {
      /* signing out must always finish */
    }
  }
}
