/*
 * Makes a key for the games bot door (supabase/games/PASTE_IN_SUPABASE_SQL_EDITOR_bot_door.sql).
 *
 *   npx tsx tools/games-generate/make-bot-key.ts
 *
 * It prints the KEY (keep it on your own computer, in the GAMES_BOT_KEY environment variable; never in a chat, a commit
 * or a cloud session) and its HASH (the only thing that goes in the SQL file, and the only thing the person who runs it
 * needs). Run it again for a new key: update the hash in the database, and the old key stops working.
 */
import { createHash, randomBytes } from 'node:crypto';

const key = `gk_${randomBytes(32).toString('base64url')}`;
const hash = createHash('sha256').update(key).digest('hex');
console.log(`KEY (keep it secret, only on your computer):\n  ${key}\n\nHASH (put this on the KEY HASH line of the SQL file; safe to share):\n  ${hash}\n`);
