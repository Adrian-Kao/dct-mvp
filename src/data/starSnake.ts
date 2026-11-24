import { linksFrom } from "./attention";
import type { ScenarioFixture } from "./scenarioTypes";

/**
 * Station 2 · 星團貪吃蛇. The visitor grabs a lit star and the snake's head follows the hand.
 * From the star it last ate, every other star has an attention weight (under the current head):
 * a strong one is eaten (body grows, beam lights), a weak one bounces the snake and costs a segment.
 * Opening the hand coils the snake into one new star. Three rounds, the knob changes the head between them.
 */
export const SNAKE_ROUNDS = 3;
export const ROUND_MS = 25_000;
export const IDLE_DEMO_MS = 15_000;

/** The star that lights up at the start of a round: round 1 is 想念 (the first key word). */
export function roundStart(scenario: ScenarioFixture, round: number): string {
  const keys = scenario.attention.keywordTokenIds.length ? scenario.attention.keywordTokenIds : [scenario.inputTokens[0].id];
  return keys[round % keys.length];
}

/** A pull counts as strong when it is above an even share (1 / number of other stars). */
export function strongThreshold(scenario: ScenarioFixture): number {
  return 1 / Math.max(1, scenario.inputTokens.length - 1);
}

export type BiteResult =
  | { result: "eat"; weight: number; points: number }
  | { result: "bounce"; weight: number }
  | { result: "ignore" };

/** What happens when the snake's head, last having eaten `chain`'s tail, touches `targetId`. */
export function bite(scenario: ScenarioFixture, chain: string[], targetId: string, head: number): BiteResult {
  if (!chain.length || chain.includes(targetId)) return { result: "ignore" };
  const from = chain[chain.length - 1];
  const weight = linksFrom(scenario, from, head).find((link) => link.tokenId === targetId)?.weight ?? 0;
  return weight >= strongThreshold(scenario) ? { result: "eat", weight, points: Math.round(weight * 100) } : { result: "bounce", weight };
}

/** The stars the snake could eat next: strong pulls from its tail that are not in the body yet, strongest first. */
export function edibleNext(scenario: ScenarioFixture, chain: string[], head: number) {
  if (!chain.length) return [];
  const threshold = strongThreshold(scenario);
  return linksFrom(scenario, chain[chain.length - 1], head)
    .filter((link) => link.weight >= threshold && !chain.includes(link.tokenId))
    .sort((a, b) => b.weight - a.weight);
}

/** Points for a chain: the weight of every bite along it, ×100. */
export function chainScore(scenario: ScenarioFixture, chain: string[], head: number): number {
  let total = 0;
  for (let index = 1; index < chain.length; index += 1) {
    total += Math.round((linksFrom(scenario, chain[index - 1], head).find((link) => link.tokenId === chain[index])?.weight ?? 0) * 100);
  }
  return total;
}

/** The auto demo (and the presenter's jump): always bite the strongest pull until none is left. */
export function greedyChain(scenario: ScenarioFixture, start: string, head: number, maxLength = scenario.inputTokens.length): string[] {
  const chain = [start];
  while (chain.length < maxLength) {
    const next = edibleNext(scenario, chain, head)[0];
    if (!next) break;
    chain.push(next.tokenId);
  }
  return chain;
}

/** Every star that ended up in a round's new star, first appearance first. */
export function mergedStars(chains: string[][]): string[] {
  return [...new Set(chains.flat())];
}
