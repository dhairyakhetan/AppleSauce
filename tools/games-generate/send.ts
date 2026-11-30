/*
 * Sends checked question files to the database through the bot door, as the games bot. They land in Waiting for HoDs.
 *
 *   export GAMES_BOT_KEY=...          (the key from make-bot-key.ts; only on your computer)
 *   npx tsx tools/games-generate/send.ts                      a dry run over games-questions/: nothing is sent
 *   npx tsx tools/games-generate/send.ts --first 1 --yes      a test: sends one question
 *   npx tsx tools/games-generate/send.ts --yes                sends every file in games-questions/ that has no errors
 *   npx tsx tools/games-generate/send.ts games-questions/CBSE08SST04.txt --yes
 *
 * The address and public key of the project are read from SUPABASE_URL and SUPABASE_KEY, or from VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY in the repository's .env. The bot key is never printed or saved. A file with any error
 * is not sent (run check.ts on it). What was sent is remembered in out/ledger.json next to this script, so running it
 * again skips unchanged files.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadList } from './list';
import { doorPost, sendFiles, type Ledger, type Post } from './sender';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

/** KEY=value lines of the repository's .env (no quotes handling beyond stripping a pair of them). */
function dotEnv(): Record<string, string> {
  const f = join(root, '.env');
  if (!existsSync(f)) return {};
  return Object.fromEntries(readFileSync(f, 'utf8').split(/\r?\n/).flatMap((l) => {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    return m ? [[m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]] : [];
  }));
}

function args() {
  const a = process.argv.slice(2);
  const val = (k: string) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined; };
  const skip = new Set([val('first')].filter(Boolean));
  const targets = a.filter((x) => !x.startsWith('--') && !skip.has(x));
  return { targets: targets.length ? targets : [join(root, 'games-questions')], yes: a.includes('--yes'), first: val('first') ? Number(val('first')) : undefined };
}

function gather(targets: string[]): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const t of targets) {
    if (!existsSync(t)) { console.error(`Not found: ${t}`); process.exit(1); }
    const names = statSync(t).isDirectory() ? readdirSync(t).filter((n) => n.endsWith('.txt')).sort().map((n) => join(t, n)) : [t];
    for (const f of names) out.push({ name: basename(f), text: readFileSync(f, 'utf8') });
  }
  return out;
}

async function main() {
  const o = args();
  if (o.first !== undefined && !(o.first >= 1)) { console.error('--first needs a number, such as --first 1.'); process.exit(1); }
  const env = { ...dotEnv(), ...process.env };
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const publicKey = env.SUPABASE_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const botKey = env.GAMES_BOT_KEY;
  if (o.yes && (!url || !publicKey || !botKey)) {
    console.error('To send, set GAMES_BOT_KEY (from make-bot-key.ts), and the project address and public key (SUPABASE_URL and SUPABASE_KEY, or VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env).');
    process.exit(1);
  }
  const files = gather(o.targets);
  if (!files.length) { console.error('No .txt files to send.'); process.exit(1); }

  const ledgerFile = join(here, 'out', 'ledger.json');
  const ledger: Ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : {};
  const post = o.yes ? doorPost(url!, publicKey!, botKey!) : (async () => { throw new Error('dry run'); }) as Post;
  const { results, ledger: next } = await sendFiles(files, loadList(), post, { dry: !o.yes, first: o.first, ledger });

  let sent = 0, already = 0, problems = 0;
  for (const r of results) {
    const state = r.problem ? `NOT SENT: ${r.problem}` : r.skipped === 'dry run' ? `would send ${r.questions}` : r.skipped ? 'skipped (already sent, unchanged)'
      : `sent ${r.sent}, already there ${r.already}, sent back before ${r.sentBack}${r.batches.length ? `, batch ${r.batches.join(', ')}` : ''}`;
    console.log(`${r.file}: ${state}`);
    sent += r.sent; already += r.already; if (r.problem) problems++;
  }
  if (o.yes) {
    mkdirSync(dirname(ledgerFile), { recursive: true });
    writeFileSync(ledgerFile, JSON.stringify(next, null, 1));
    console.log(`\nSent ${sent} question(s) to Waiting${already ? `, ${already} were already there` : ''}.${problems ? ` ${problems} file(s) were not sent.` : ''}`);
  } else {
    console.log('\nDry run: nothing was sent. Add --yes to send (try --first 1 --yes for a one-question test).');
  }
  process.exit(problems ? 1 : 0);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
