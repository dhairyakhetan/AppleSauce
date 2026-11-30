/*
 * Writes /games revision questions with Claude, checks every question with the site's own checker, and saves a text
 * file per chapter that you paste into Write questions (Send for approval, as usual: HoDs still approve).
 *
 *   cd tools/games-generate && npm install
 *   export ANTHROPIC_API_KEY=...            (stays on your computer; never put it in the site or the repository)
 *   npx tsx generate.ts --board CBSE --class 8 --subject "Social Science" --chapter 4
 *   npx tsx generate.ts --board CBSE --class 8 --subject "Social Science" --chapter all --model haiku
 *
 * Options: --model haiku|sonnet|opus (default sonnet), --effort low|medium|high (default medium), --material file.txt
 * (notes for one chapter), --rounds 3 (fix rounds), --parallel 3 (chapters at once), --out folder (default ./out),
 * --dry (list what would run and stop: spends nothing).
 */
import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chaptersFor } from '../../src/lib/games/catalog';
import { chapterId, checkBoard, checkClass, checkSubject } from '../../src/lib/games/details';
import type { ListChapter } from '../../src/lib/games/rows';
import { writeChapter, type Msg, type Say } from './loop';

const here = dirname(fileURLToPath(import.meta.url));
const MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' } as const;
// $ per million tokens (input, output), to show a rough cost; the real bill is on the Anthropic console
const PRICE = { haiku: [0.1, 0.5], sonnet: [2, 10], opus: [4, 20] } as const;

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined; };
  return {
    board: get('board'), cls: get('class'), subject: get('subject'), chapter: get('chapter') ?? 'all',
    model: (get('model') ?? 'sonnet') as keyof typeof MODELS, effort: (get('effort') ?? 'medium') as 'low' | 'medium' | 'high',
    material: get('material'), rounds: Number(get('rounds') ?? 3), parallel: Number(get('parallel') ?? 3),
    out: get('out') ?? join(here, 'out'), dry: a.includes('--dry'),
  };
}

/** The site's list of chapters, from the sample file (the same list the dummy mode uses; the live one is in the database). */
function loadList(): ListChapter[] {
  const raw = JSON.parse(readFileSync(join(here, '../../src/dummy/games-sample-chapters.json'), 'utf8')) as {
    groups: { board: string; class: number; subject: string; chapters: [number, string][] }[];
  };
  return raw.groups.flatMap((g) => g.chapters.map(([no, name]): ListChapter => {
    const id = chapterId(checkBoard(g.board).code, g.class, checkSubject(g.subject).code, no) ?? `${g.board}${g.class}${no}`;
    return { chapter_id: id, board: g.board, class: g.class, subject: g.subject, chapter_no: no, name, topics: [], open: true };
  }));
}

interface Usage { inp: number; out: number; cached: number }

function modelCaller(client: Anthropic, key: keyof typeof MODELS, effort: string, rules: string, usage: Usage): Say {
  return async (messages: Msg[]) => {
    const stream = client.beta.messages.stream({
      model: MODELS[key],
      max_tokens: 32000,
      // the rules are the same for every chapter, so they are cached after the first call
      system: [{ type: 'text', text: rules, cache_control: { type: 'ephemeral', ttl: '1h' } }],
      thinking: { type: 'adaptive' },
      output_config: { effort: effort as 'low' | 'medium' | 'high' },
      messages,
      // a policy decline is re-run on a fallback model inside the same call (Haiku has none)
      ...(key === 'haiku' ? {} : { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
    });
    const res = await stream.finalMessage();
    usage.inp += res.usage.input_tokens + (res.usage.cache_creation_input_tokens ?? 0);
    usage.cached += res.usage.cache_read_input_tokens ?? 0;
    usage.out += res.usage.output_tokens;
    if (res.stop_reason === 'refusal') throw new Error(`The model declined (${res.stop_details?.category ?? 'no reason given'}).`);
    if (res.stop_reason === 'max_tokens') throw new Error('The reply was cut off at the length limit.');
    return res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  };
}

async function main() {
  const o = args();
  if (!o.board || !o.cls || !o.subject) { console.error('Need --board, --class and --subject (see the top of generate.ts).'); process.exit(1); }
  if (!(o.model in MODELS)) { console.error('--model is haiku, sonnet or opus.'); process.exit(1); }
  const list = loadList();
  const picked = chaptersFor(list, o.board, o.cls, o.subject);
  if (!picked.length) { console.error(`No chapters on the list for ${o.board}, Class ${o.cls}, ${o.subject}.`); process.exit(1); }
  const chapters = o.chapter === 'all' ? picked : picked.filter((c) => c.chapter_no === Number(o.chapter));
  if (!chapters.length) { console.error(`Chapter ${o.chapter} isn't on the list (it has ${picked.map((c) => c.chapter_no).join(', ')}).`); process.exit(1); }
  console.log(`${chapters.length} chapter(s), ${MODELS[o.model]}, effort ${o.effort}${o.dry ? ' (dry run: nothing sent)' : ''}`);
  chapters.forEach((c) => console.log(`  ${c.chapter_no}: ${c.name}`));
  if (o.dry) return;
  if (!process.env.ANTHROPIC_API_KEY) { console.error('Set ANTHROPIC_API_KEY first (export ANTHROPIC_API_KEY=...).'); process.exit(1); }

  const rules = readFileSync(join(here, '../../public/games/instructions.md'), 'utf8');
  const material = o.material ? readFileSync(o.material, 'utf8') : '';
  const usage: Usage = { inp: 0, out: 0, cached: 0 };
  const say = modelCaller(new Anthropic(), o.model, o.effort, rules, usage);
  mkdirSync(o.out, { recursive: true });

  const report: string[] = [];
  const queue = [...chapters];
  const worker = async () => {
    for (let ch = queue.shift(); ch; ch = queue.shift()) {
      try {
        const w = await writeChapter(ch, list, say, { material, rounds: o.rounds });
        writeFileSync(join(o.out, `${ch.chapter_id}.txt`), w.text + '\n');
        const note = `${ch.chapter_id} ${ch.name}: ${w.kept} questions kept, ${w.dropped.length} dropped, ${w.doubts} with a note for the HoD, ${w.rounds} fix round(s)`;
        console.log(note);
        report.push(note, ...w.dropped.map((d) => `    dropped "${d.question}": ${d.why}`));
      } catch (e) {
        const note = `${ch.chapter_id} ${ch.name}: FAILED, ${(e as Error).message}`;
        console.error(note);
        report.push(note);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.parallel, chapters.length)) }, worker));

  writeFileSync(join(o.out, 'report.txt'), report.join('\n') + '\n');
  const [pi, po] = PRICE[o.model];
  const cost = (usage.inp * pi + usage.cached * pi * 0.1 + usage.out * po) / 1e6;
  console.log(`Saved to ${o.out}. Tokens: ${usage.inp} in, ${usage.cached} from cache, ${usage.out} out (about $${cost.toFixed(2)}).`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
