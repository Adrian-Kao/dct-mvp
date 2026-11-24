import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { bite, chainScore, edibleNext, greedyChain, mergedStars, roundStart, strongThreshold } from "../data/starSnake";

const scenario = validateScenario(rawScenario);

describe("station 2 star snake", () => {
  it("starts round 1 on 想念", () => {
    expect(roundStart(scenario, 0)).toBe("t04");
    expect(strongThreshold(scenario)).toBeCloseTo(1 / 6);
  });

  it("eats a strong pull and bounces off a weak one", () => {
    const strong = edibleNext(scenario, ["t04"], 0)[0];
    expect(strong.tokenId).toBe("t06"); // 想念 pulls the second 人 hardest under 整體
    expect(bite(scenario, ["t04"], "t06", 0)).toMatchObject({ result: "eat", points: Math.round(strong.weight * 100) });
    const weak = edibleNext(scenario, ["t04"], 0).length;
    expect(weak).toBeGreaterThan(0);
    const weakest = ["t01", "t03", "t05", "t06", "t07"].find((id) => bite(scenario, ["t04"], id, 0).result === "bounce");
    expect(weakest).toBeDefined();
    expect(bite(scenario, ["t04", "t06"], "t04", 0).result).toBe("ignore");
  });

  it("scores a chain and finds the greedy path, which changes with the head", () => {
    const chain = greedyChain(scenario, "t04", 0);
    expect(chain[0]).toBe("t04");
    expect(chain.length).toBeGreaterThan(1);
    expect(chainScore(scenario, chain, 0)).toBeGreaterThan(0);
    expect(greedyChain(scenario, "t04", 1)).not.toEqual(chain);
    expect(mergedStars([["t04", "t02"], ["t01", "t02"]])).toEqual(["t04", "t02", "t01"]);
  });
});
