const STOPWORDS = new Set(
  ('a an the to of in on for with and or is are be do does how what when where which why my i you it this that from as at by can should would could use using add get set new' +
    ' la el los las un una de del en y o que como para por con se es son al lo mas pero sus le ya')
    .split(/\s+/)
    .filter(Boolean),
);

/** Light stemming so "queries"/"query" and "endpoints"/"endpoint" match. */
function stem(token) {
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && token.length > 3) return token.slice(0, -1);
  return token;
}

/** Tokenize text for the offline routing proxy. */
export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .split(/[^a-z0-9.+#]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map(stem);
}

/** Score how much a prompt matches a skill name/description. */
export function scoreSkill(promptTokens, skill) {
  const name = String(skill.name ?? '');
  const description = String(skill.description ?? skill.data?.description ?? '');
  const nameTokens = new Set(tokenize(name.replace(/^dotnet-/, '')));
  const descriptionTokens = new Set(tokenize(description));
  let score = 0;
  for (const token of new Set(promptTokens)) {
    if (nameTokens.has(token)) score += 1;
    if (descriptionTokens.has(token)) score += 1;
  }
  return score;
}

/**
 * Deterministic lexical router used as a PROXY metric for description quality.
 * It is not an LLM: it only proves the descriptions contain the vocabulary of
 * the prompts they should attract. The router skill is the fallback.
 */
export function routePrompt(prompt, skills, { fallback = 'dotnet', minScore = 2 } = {}) {
  const promptTokens = tokenize(prompt);
  const scored = skills
    .filter((skill) => skill.name !== fallback)
    .map((skill) => ({ name: skill.name, score: scoreSkill(promptTokens, skill) }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const best = scored[0];
  return { skill: best && best.score >= minScore ? best.name : fallback, scores: scored };
}
