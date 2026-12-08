import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { bestKey, focusSetup, lightsFor, nextCandidates, parallelPulls, readEnergy, ringTotals, ringWords, roundTokens, tokenHue } from "../data/starGravity";
import type { ScenarioFixture } from "../data/scenarioTypes";

const scenario = validateScenario(rawScenario);

describe("星團引力: the glowing pad", () => {
  it("colours tokens by their embedding: the two 人 share a colour", () => {
    expect(tokenHue(scenario, "t02")).toBe(tokenHue(scenario, "t06"));
    expect(tokenHue(scenario, "t04")).not.toBe(tokenHue(scenario, "t02"));
  });

  it("rings the pad with answer words; each token lights some of them", () => {
    const ring = ringWords(scenario);
    expect(ring).toHaveLength(8);
    expect(ring.every((word) => scenario.answer.tokens.includes(word))).toBe(true);
    expect(roundTokens(scenario)).toHaveLength(7);
    expect(lightsFor(scenario, "t04")[0]).toEqual({ word: "想念", weight: 0.9 });
    // Same word, different context: the two 人 light different segments.
    expect(lightsFor(scenario, "t02").map((light) => light.word)).not.toEqual(lightsFor(scenario, "t06").map((light) => light.word));
    expect(Math.max(...Object.values(ringTotals(scenario)))).toBe(1);
    expect(bestKey(scenario, "t06")).toBe("t04");
  });

  it("makes up a ring and lights without hand-written data", () => {
    const plain = { ...scenario, pulse: undefined } as ScenarioFixture;
    const ring = ringWords(plain);
    expect(ring.length).toBeGreaterThanOrEqual(4);
    for (const id of roundTokens(plain)) {
      const lights = lightsFor(plain, id);
      expect(lights.length).toBeGreaterThanOrEqual(1);
      expect(lights.every((light) => ring.includes(light.word))).toBe(true);
    }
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
