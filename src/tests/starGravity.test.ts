import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { bestKey, focusSetup, nextCandidates, pairFit, parallelPulls, playableQueries, readEnergy, sideOrder, tokenHue } from "../data/starGravity";
import type { ScenarioFixture } from "../data/scenarioTypes";

const scenario = validateScenario(rawScenario);

describe("星團引力: Query (凸) meets Key (凹)", () => {
  it("colours tokens by their embedding: the two 人 share a colour", () => {
    expect(tokenHue(scenario, "t02")).toBe(tokenHue(scenario, "t06"));
    expect(tokenHue(scenario, "t04")).not.toBe(tokenHue(scenario, "t02"));
    expect(sideOrder(scenario)).toHaveLength(scenario.inputTokens.length);
  });

  it("measures a fit as the query's attention weight on that key", () => {
    const best = pairFit(scenario, "t06", "t04");
    expect(best).toMatchObject({ best: true, relative: 1 });
    expect(best.fit).toBeCloseTo(0.32 / 0.86, 2);
    const weak = pairFit(scenario, "t06", "t07");
    expect(weak.best).toBe(false);
    expect(weak.relative).toBeLessThan(0.2);
    expect(bestKey(scenario, "t05")).toBe("t06");
    expect(playableQueries(scenario)).not.toContain("t07");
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
