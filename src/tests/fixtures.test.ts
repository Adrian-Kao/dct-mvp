import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";

describe("scenario fixture", () => {
  const scenario = validateScenario(rawScenario);

  it("reconstructs the fixed question exactly", () => {
    expect(scenario.inputTokens.map((token) => token.text).join("")).toBe(scenario.question);
  });

  it("has a non-empty answer token sequence", () => {
    expect(scenario.answer.tokens.length).toBeGreaterThan(0);
    expect(scenario.answer.tokens.every((token) => token.length > 0)).toBe(true);
  });

  it("rejects incomplete or misleading fixture data", () => {
    const noAnswer = structuredClone(rawScenario);
    noAnswer.answer.tokens = [];
    expect(() => validateScenario(noAnswer)).toThrow(/answer.tokens are required/u);
    const emptyToken = structuredClone(rawScenario);
    emptyToken.answer.tokens[1] = "";
    expect(() => validateScenario(emptyToken)).toThrow(/must be a non-empty string/u);
  });
});
