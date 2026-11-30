import type { ScenarioFixture } from "./scenarioTypes";

const PUNCTUATION = /^[\s\p{P}\p{S}]+$/u;

/** Small stable hash, so the same answer always shows the same numbers. */
function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return (value >>> 0) / 4294967295;
}

/**
 * Station 3: the chance the model gave the word in each bubble when it was picked (illustrative,
 * like every number in this prototype). The JSON may list `answer.probabilities`; otherwise a stable
 * stand-in: punctuation is near certain, words land between 28% and 86%.
 */
export function answerProbability(scenario: ScenarioFixture, index: number): number {
  const listed = scenario.answer.probabilities?.[index];
  if (typeof listed === "number" && listed > 0 && listed <= 1) return listed;
  const token = scenario.answer.tokens[index] ?? "";
  const roll = hash(`${scenario.seed}:${index}:${token}`);
  if (PUNCTUATION.test(token)) return 0.9 + roll * 0.08;
  return 0.28 + roll * 0.58;
}

export const percent = (value: number) => `${Math.round(value * 100)}%`;
