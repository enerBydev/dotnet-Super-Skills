import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAPS_FILE, addGap, closeGap, parseGaps } from '../lib/gaps.mjs';

const USAGE = 'gaps: usage: gaps add "message" [--skill dotnet-x] [--date YYYY-MM-DD] | gaps list | gaps close <n>';

function readGaps(root) {
  const file = join(root, GAPS_FILE);
  return { file, text: existsSync(file) ? readFileSync(file, 'utf8') : '' };
}

/**
 * Calendar date stamped on new entries, always UTC (`YYYY-MM-DD`). UTC keeps
 * the stamp deterministic across timezones and matches the ISO timestamps used
 * elsewhere in the CLI; `now` is injectable for tests.
 */
export function today(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Append-only feedback loop in gaps.md: agents record missing or shallow
 * knowledge (`add`), maintainers read it (`list`) and resolve it (`close`).
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const subcommand = args._?.[0];
  const rest = args._ ?? [];
  const { file, text } = readGaps(root);

  if (subcommand === 'add') {
    const message = rest.slice(1).join(' ');
    const date = args.date === undefined ? today(ctx.now) : String(args.date);
    const next = addGap(text, { message, skill: args.skill ? String(args.skill) : null, date });
    writeFileSync(file, next);
    metrics.inc('gaps_added');
    const parsed = parseGaps(next);
    metrics.gauge('open_gaps', parsed.open.length);
    metrics.gauge('closed_gaps', parsed.closed.length);
    log.info('gaps.added', { msg: `${GAPS_FILE}: ${parsed.open.length} open, ${parsed.closed.length} closed` });
    return;
  }

  if (subcommand === 'close') {
    const next = closeGap(text, rest[1]);
    writeFileSync(file, next);
    metrics.inc('gaps_closed');
    const parsed = parseGaps(next);
    metrics.gauge('open_gaps', parsed.open.length);
    metrics.gauge('closed_gaps', parsed.closed.length);
    log.info('gaps.closed', { msg: `${GAPS_FILE}: ${parsed.open.length} open, ${parsed.closed.length} closed` });
    return;
  }

  if (subcommand === 'list' || subcommand === undefined) {
    const parsed = parseGaps(text || '');
    metrics.gauge('open_gaps', parsed.open.length);
    metrics.gauge('closed_gaps', parsed.closed.length);
    console.log(`${GAPS_FILE}: ${parsed.open.length} open, ${parsed.closed.length} closed`);
    parsed.open.forEach((entry, index) => {
      const skill = entry.skill ? `[${entry.skill}] ` : '';
      console.log(`  ${index + 1}. (${entry.date ?? 'no date'}) ${skill}${entry.message}`);
    });
    log.info('gaps.listed', { msg: `${parsed.open.length} open, ${parsed.closed.length} closed` });
    return;
  }

  throw new Error(`unknown gaps subcommand: ${subcommand}\n${USAGE}`);
}
