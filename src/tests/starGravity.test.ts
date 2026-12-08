import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { bestKey, focusSetup, nextCandidates, pairSimilarity, parallelPulls, readEnergy, SNAP_SIMILARITY, synonymOrder, synonymPairs, tokenHue } from "../data/starGravity";
import type { ScenarioFixture } from "../data/scenarioTypes";

const scenario = validateScenario(rawScenario);

describe("星團引力: tokens and their synonyms", () => {
  it("colours tokens by their embedding: the two 人 share a colour", () => {
    expect(tokenHue(scenario, "t02")).toBe(tokenHue(scenario, "t06"));
    expect(tokenHue(scenario, "t04")).not.toBe(tokenHue(scenario, "t02"));
  });

  it("pairs each content token (each text once) with its closest neighbour", () => {
    const pairs = synonymPairs(scenario);
    expect(pairs.map((pair) => `${pair.text}=${pair.synonym}`)).toEqual(["為什麼=為何", "人=人類", "會=能夠", "想念=思念", "一個=某個"]);
    expect(new Set(pairs.map((pair) => pair.shape)).size).toBe(5);
    const order = synonymOrder(scenario);
    expect([...order].sort()).toEqual(pairs.map((pair) => pair.tokenId).sort());
    expect(order.every((id, index) => pairs[index].tokenId !== id)).toBe(true); // shuffled: none level with its token
  });

  it("snaps only a token and its own synonym", () => {
    expect(pairSimilarity(scenario, "t04", "t04")).toBeCloseTo(0.91);
    for (const a of ["t01", "t02", "t03", "t04", "t05"]) {
      for (const b of ["t01", "t02", "t03", "t04", "t05"]) {
        expect(pairSimilarity(scenario, a, b) >= SNAP_SIMILARITY).toBe(a === b);
      }
    }
    expect(bestKey(scenario, "t06")).toBe("t04");
  });

  it("falls back to common synonyms without hand-written neighbours", () => {
    const plain = { ...scenario, magnet: undefined } as ScenarioFixture;
    expect(synonymPairs(plain).map((pair) => pair.synonym)).toEqual(["為何", "人類", "能夠", "思念", "某個"]);
  });

  it("reads the target by the key it fits best", () => {
    const setup = focusSetup(scenario);
    expect(setup.targetId).toBe("t06");
    expect(readEnergy(setup, { t04: 1 })).toBe("被想念的人");
    expect(readEnergy(setup, { t04: 0.5, t05: 0.4 })).toBe("心裡那一個、被想念的人");
  });

  it("works for a question without hand-written data", () => {
    const plain = { ...scenario, magnet: undefined, focus: undefined, handoff: undefined } as ScenarioFixture;
    expect(focusSetup(plain).modelReading).toBeTruthy();
    expect(nextCandidates(plain).find((candidate) => candidate.picked)?.text).toBe(plain.answer.tokens[0]);
  });

  it("lets every star query at once under several heads, then draws the answer's first token", () => {
    const pulls = parallelPulls(scenario, 3);
    expect(pulls).toHaveLength(scenario.inputTokens.length * 3);
    expect(pulls.every((pull) => pull.from !== pull.to)).toBe(true);
    const candidates = nextCandidates(scenario);
    expect(candidates[0].probability).toBeGreaterThanOrEqual(candidates[1].probability);
    expect(candidates.filter((candidate) => candidate.picked).map((candidate) => candidate.text)).toEqual(["想念"]);
  });
});
