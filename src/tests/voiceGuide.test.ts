import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { createInitialState } from "../app/experienceReducer";
import { RETURN_LINES, stationCardContent, VOICE_GUIDE } from "../data/stationCards";
import { validateScenario } from "../data/validateScenario";

const scenario = validateScenario(rawScenario);

describe("voice guide (5 stations)", () => {
  it("calls the visitor 模型 (never 你) until station 4's 「現在，換你問了。」", () => {
    for (const scene of ["input", "tokenization", "vector", "generation", "output"] as const) {
      VOICE_GUIDE[scene].lines.forEach((line) => expect(line).not.toContain("你"));
    }
    expect(RETURN_LINES[0]).toContain("你回來了");
  });

  it("never says 理解 at station 2", () => {
    const state = { ...createInitialState(scenario.id), gravity: { grabbedId: null, grabHistory: ["t04"], head: 0, headTurns: 0, mergedIds: ["t04", "t06", "t02"], source: "user" as const } };
    const outro = stationCardContent({ kind: "outro", scene: "vector", target: "generation" }, state, scenario)!;
    const intro = stationCardContent({ kind: "intro", scene: "vector" }, state, scenario)!;
    expect([outro.title, ...outro.lines, intro.title, ...intro.lines].join("")).not.toContain("理解");
    expect(outro.title).toBe("人看的是意思。模型看的是引力。");
  });

  it("fills the station 4 question in, and numbers the stations 0 to 4", () => {
    const card = stationCardContent({ kind: "intro", scene: "output" }, createInitialState(scenario.id), scenario)!;
    expect(card.kicker).toBe("站 4 / 4 · 輸出");
    expect(card.lines.join("")).toContain("模型剛剛回答了：「為什麼人會想念一個人？」");
  });
});
