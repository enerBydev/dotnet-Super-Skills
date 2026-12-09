/** True for negative number literals such as `-1` or `-0.5`: values, not flags. */
function isNegativeNumber(token) {
  return /^-\d/.test(token);
}

/**
 * Parse `--key value`, `--key=value`, `--flag`, positional arguments and the
 * `--` terminator. A token that starts with a single `-` followed by a digit is
 * treated as a value, so `--min-accuracy -1` works; other `-` tokens stay
 * option-like instead of being swallowed as values.
 */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && (!next.startsWith('-') || isNegativeNumber(next))) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}
