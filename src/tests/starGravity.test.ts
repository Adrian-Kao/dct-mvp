import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import {
  emptyEnergy, focusSetup, magnetParticles, magnetStars, nextCandidates, orbitRadius, parallelPulls, pour, pullBack, pullOf, pullRate, readEnergy, scoreFocus, similarity, spent, visitsNeeded,
} from "../data/starGravity";
import type { ScenarioFixture } from "../data/scenarioTypes";

const scenario = validateScenario(rawScenario);

describe("星團引力 I · 磁星", () => {
  it("holds 想念 first, and pulls closer words faster and tighter", () => {
    const [first] = magnetStars(scenario);
    expect(first.tokenId).toBe("t04");
    expect(pullOf(similarity(first, "思念"))).toBe("pulled");
    expect(pullOf(similarity(first, "股票"))).toBe("pushed");
    expect(orbitRadius(0.9)).toBeLessThan(orbitRadius(0.5));
    expect(pullRate(0.9)).toBeGreaterThan(pullRate(0.5));
    expect(visitsNeeded(scenario)).toBe(3);
  });

  it("has surprising and biased neighbours with a note, and floats every word once", () => {
    const notes = magnetStars(scenario).flatMap((star) => star.neighbors.filter((neighbor) => neighbor.note).map((neighbor) => neighbor.text));
    expect(notes).toEqual(expect.arrayContaining(["前任", "男人", "會議"]));
    const texts = magnetParticles(scenario).map((particle) => particle.text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts).toContain("股票");
  });

  it("derives magnets for a question without hand-written data", () => {
    const plain = { ...scenario, magnet: undefined, focus: undefined, handoff: undefined } as ScenarioFixture;
    const stars = magnetStars(plain);
    expect(stars.length).toBeGreaterThan(0);
    expect(stars.every((star) => star.neighbors.length > 0)).toBe(true);
    expect(focusSetup(plain).modelReading).toBeTruthy();
    expect(nextCandidates(plain).find((candidate) => candidate.picked)?.text).toBe(plain.answer.tokens[0]);
  });
});

describe("星團引力 II · 注意力", () => {
  const setup = focusSetup(scenario);

  it("targets the second 人, with the model's weights adding to 1", () => {
    expect(setup.targetId).toBe("t06");
    expect(setup.others).not.toContain("t06");
    expect(Object.values(setup.model).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
    expect(readEnergy(setup, setup.model)).toBe(setup.modelReading);
    expect(setup.surprise?.tokenId).toBe("t01"); // attention sink on 為什麼
  });

  it("keeps the total at 100%: the pool first, then the other stars give way", () => {
    let energy = emptyEnergy(setup);
    energy = pour(energy, "t04", 0.7);
    energy = pour(energy, "t05", 0.3);
    expect(spent(energy)).toBeCloseTo(1);
    energy = pour(energy, "t02", 0.2);
    expect(spent(energy)).toBeCloseTo(1);
    expect(energy.t02).toBeCloseTo(0.2);
    expect(energy.t04).toBeLessThan(0.7);
    energy = pullBack(energy, 0.5);
    expect(spent(energy)).toBeCloseTo(0.5);
  });

  it("reads the target live: unknown, one star, a pair, or blurred", () => {
    expect(readEnergy(setup, emptyEnergy(setup))).toBe("？？的人");
    expect(readEnergy(setup, { ...emptyEnergy(setup), t04: 0.9 })).toBe("被想念的人");
    expect(readEnergy(setup, { ...emptyEnergy(setup), t04: 0.5, t05: 0.4 })).toBe("心裡那一個、被想念的人");
    const even = Object.fromEntries(setup.others.map((id) => [id, 1 / setup.others.length]));
    expect(readEnergy(setup, even)).toBe("說不清是誰的人");
  });

  it("scores a split close to the model's higher than a far one", () => {
    const near = scoreFocus(setup, setup.model);
    const far = scoreFocus(setup, { ...emptyEnergy(setup), t07: 1 });
    expect(near.match).toBeCloseTo(1);
    expect(far.match).toBeLessThan(0.2);
    expect(far.focus).toBe(1);
    expect(near.power).toBeGreaterThan(far.power);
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
