import { spawnSync } from 'node:child_process';

/**
 * Optional LLM routing runner. When EVAL_RUNNER (or --runner) is set, the eval
 * command sends { prompt, skills[] } as JSON on stdin and expects the chosen
 * skill id as the last stdout line. This replaces the lexical proxy with a real
 * model decision without adding a dependency.
 */
export function runLlmRouter(prompt, skills, { command, cwd, timeout = 120000 } = {}) {
  if (!command) return null;
  const payload = JSON.stringify({
    prompt,
    skills: skills.map((skill) => ({
      name: skill.name,
      description: String(skill.description ?? skill.data?.description ?? ''),
    })),
  });
  const result = spawnSync(command, { shell: true, input: payload, encoding: 'utf8', timeout, cwd });
  if (result.error) throw new Error(`EVAL_RUNNER failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`EVAL_RUNNER exited ${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
  }
  const lines = (result.stdout || '')
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) throw new Error('EVAL_RUNNER produced no output');
  return lines[lines.length - 1];
}
