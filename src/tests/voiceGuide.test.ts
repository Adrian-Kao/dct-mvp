import { describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { createInitialState } from "../app/experienceReducer";
import { RETURN_LINES, stationCardContent, SYSTEM_LINES, VOICE_GUIDE } from "../data/stationCards";
import { validateScenario } from "../data/validateScenario";

const scenario = validateScenario(rawScenario);

describe("voice guide (5 stations)", () => {
  it("uses the direct script: every station says what the AI does and what to do", () => {
    expect(VOICE_GUIDE.input.lines[0]).toBe("你現在是一個 AI。");
    expect(VOICE_GUIDE.vector.title).toContain("找鄰居");
    expect(SYSTEM_LINES.vectorAttention.map((line) => line.text).join("")).toContain("你只有一份能量");
    expect(RETURN_LINES[0]).toContain("交給下一個人");
  });

  it("never says 理解 at station 2", () => {
    const state = { ...createInitialState(scenario.id), gravity: { phase: "predicted" as const, magnet: 0, visited: ["t04", "t02", "t01"], energy: { t04: 0.6, t05: 0.4 }, score: null, reading: "心裡那一個、被想念的人", picked: "想念", source: "user" as const } };
    const outro = stationCardContent({ kind: "outro", scene: "vector", target: "generation" }, state, scenario)!;
    const intro = stationCardContent({ kind: "intro", scene: "vector" }, state, scenario)!;
    expect([outro.title, ...outro.lines, intro.title, ...intro.lines].join("")).not.toContain("理解");
    expect(outro.title).toBe("人看的是意思。模型看的是引力。");
  });

  it("fills the station 4 question in, and numbers the stations 0 to 4", () => {
    const card = stationCardContent({ kind: "intro", scene: "output" }, createInitialState(scenario.id), scenario)!;
    expect(card.kicker).toBe("站 4 / 4 · 輸出");
    expect(card.lines.join("")).toContain("你回答了：「為什麼人會想念一個人？」");
  });
});

describe("voice clips", () => {
  it("splits the station 4 line around the live question, which is always read by text-to-speech", async () => {
    const { introVoice } = await import("../data/stationCards");
    const segments = introVoice("output", scenario);
    expect(segments.map((segment) => segment.id)).toEqual(["output-intro-1", "output-intro-2a", undefined, "output-intro-2b"]);
    expect(segments[2].text).toBe("為什麼人會想念一個人？");
  });

  it("lists every recorded clip once, with a unique name", async () => {
    const { voiceClipList } = await import("../data/stationCards");
    const clips = voiceClipList(scenario);
    expect(new Set(clips.map((clip) => clip.id)).size).toBe(clips.length);
    expect(clips.map((clip) => clip.id)).toContain("vector-intro-3");
    expect(clips.map((clip) => clip.id)).toContain("output-system-2");
  });

  it("prefers a Taiwan Chinese voice", async () => {
    const { pickChineseVoice } = await import("../audio/voice");
    const voice = (name: string, lang: string) => ({ name, lang, localService: true }) as SpeechSynthesisVoice;
    expect(pickChineseVoice([voice("en", "en-US"), voice("cn", "zh-CN"), voice("tw", "zh-TW")])?.name).toBe("tw");
    expect(pickChineseVoice([voice("en", "en-US")])).toBeNull();
    const online = { name: "Microsoft HsiaoChen Online (Natural) - Chinese (Taiwan)", lang: "zh-TW", localService: false } as SpeechSynthesisVoice;
    expect(pickChineseVoice([voice("Microsoft Hanhan", "zh-TW"), online])?.name).toBe(online.name);
  });
});

describe("voice clip list for the generator script", () => {
  it("scripts/voice-clips.json matches the lines in stationCards.ts", async () => {
    const { voiceClipList } = await import("../data/stationCards");
    const saved = (await import("../../scripts/voice-clips.json")).default;
    expect(saved).toEqual(voiceClipList(scenario));
  });
});
