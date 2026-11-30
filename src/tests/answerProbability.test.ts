import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { answerProbability, percent } from "../data/answerProbability";

const scenario = validateScenario(rawScenario);

describe("station 3 bubble probabilities", () => {
  it("gives every answer token a stable, illustrative chance", () => {
    scenario.answer.tokens.forEach((_, index) => {
      const value = answerProbability(scenario, index);
      expect(value).toBeGreaterThan(0.2);
      expect(value).toBeLessThanOrEqual(1);
      expect(answerProbability(scenario, index)).toBe(value);
    });
    expect(answerProbability(scenario, scenario.answer.tokens.indexOf("，"))).toBeGreaterThan(0.89);
    expect(percent(0.456)).toBe("46%");
  });

  it("uses listed probabilities when the scenario has them", () => {
    const listed = { ...scenario, answer: { ...scenario.answer, probabilities: scenario.answer.tokens.map(() => 0.5) } };
    expect(answerProbability(validateScenario(listed), 0)).toBe(0.5);
    expect(() => validateScenario({ ...scenario, answer: { ...scenario.answer, probabilities: [2] } })).toThrow();
  });
});
