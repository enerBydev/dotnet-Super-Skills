import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { splitSections } from '../lib/markdown.mjs';
import { repoPaths } from '../lib/repo.mjs';

/**
 * Print one normalized document (or one H2 section of it) from
 * .cache/normalized/<source>/<path>, the material distillation starts from.
 * `--out` writes it to a file instead of stdout.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const source = args.source ? String(args.source) : null;
  const rel = args.path ? String(args.path) : null;
  if (!source || !rel) throw new Error('excerpt: --source <id> and --path <relative path> are required');

  const sourceDir = join(paths.normalized, source);
  const file = resolve(sourceDir, rel);
  if (file !== sourceDir && !file.startsWith(sourceDir + sep)) throw new Error(`excerpt: path escapes the source directory: ${rel}`);
  if (!existsSync(file)) {
    const hint = existsSync(sourceDir) ? `under ${rel ? join('.cache/normalized', source) : sourceDir}` : `no normalized docs for source "${source}" (run "node tools/cli.mjs build" first)`;
    throw new Error(`excerpt: file not found: .cache/normalized/${source}/${rel} (${hint})`);
  }

  const body = readFileSync(file, 'utf8');
  let output = body;
  if (args.section) {
    const wanted = String(args.section).trim().toLowerCase();
    const sections = splitSections(body);
    const section = sections.find((item) => item.level === 2 && item.heading?.toLowerCase() === wanted);
    if (!section) {
      const headings = sections.filter((item) => item.level === 2).map((item) => `"${item.heading}"`);
      throw new Error(`excerpt: section not found: "${args.section}" (available H2: ${headings.join(', ') || 'none'})`);
    }
    output = `## ${section.heading}\n\n${section.content}`.trimEnd() + '\n';
  }

  metrics.gauge('excerpt_lines', output.split('\n').length);
  metrics.gauge('excerpt_chars', output.length);
  if (args.out) {
    const outPath = resolve(root, String(args.out));
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, output);
    log.info('excerpt.written', { msg: `${args.out} (${output.length} chars)` });
    return;
  }
  process.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
  log.info('excerpt.printed', { msg: `${source}/${rel}${args.section ? `#${args.section}` : ''} (${output.length} chars)` });
}
