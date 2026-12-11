/**
 * Run context helpers: pure functions that wire a parent run to the child
 * processes it spawns so their traces can be correlated without mutating the
 * current process environment.
 */

export const PARENT_RUN_ID_ENV = 'DOTNET_SKILLS_PARENT_RUN_ID';

/** Ordered steps of the full pipeline (each one is a CLI command). */
export const DEFAULT_PIPELINE_STEPS = ['build', 'validate', 'eval', 'trace', 'adapters', 'audit', 'report'];

/**
 * Clone `baseEnv` and point DOTNET_SKILLS_PARENT_RUN_ID at `parentRunId`.
 * Without a parent id the variable is removed, so a grandchild never inherits
 * a stale ancestor by accident. `baseEnv` is never mutated.
 */
export function childEnv(baseEnv, parentRunId) {
  const env = { ...baseEnv };
  if (parentRunId) env[PARENT_RUN_ID_ENV] = String(parentRunId);
  else delete env[PARENT_RUN_ID_ENV];
  return env;
}

/** Pipeline steps from parsed CLI args (`--steps a,b,c`), defaulting to all. */
export function pipelineSteps(args = {}) {
  const raw = args.steps ?? DEFAULT_PIPELINE_STEPS.join(',');
  return String(raw)
    .split(',')
    .map((step) => step.trim())
    .filter(Boolean);
}
