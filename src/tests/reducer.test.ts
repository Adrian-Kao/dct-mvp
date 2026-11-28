import { afterEach, describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { configureCards, createInitialState, experienceReducer, type ExperienceState } from "../app/experienceReducer";
import { selectAnswer, selectVisibleAnswer } from "../app/selectors";
import { attentionHeads, linksFrom, mergeGroup, strongestLink } from "../data/attention";
import { questionProblem } from "../data/questionChain";
import type { SceneId } from "../app/sceneOrder";

const scenario = validateScenario(rawScenario);

function finishEntry(state: ExperienceState): ExperienceState {
  if (state.transitionId === null) return state;
  return experienceReducer(state, { type: "TRANSITION_READY", transitionId: state.transitionId, meta: { runId: state.runId, sceneInstanceId: state.sceneInstanceId } });
}

function sceneState(scene: SceneId): ExperienceState {
  return finishEntry(experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene, scenario }));
}

function metaOf(state: ExperienceState) {
  return { runId: state.runId, sceneInstanceId: state.sceneInstanceId };
}

describe("station 2 star-cluster gravity", () => {
  it("has a structure and a feeling head besides the overall one, each pulling 想念 toward different stars", () => {
    const heads = attentionHeads(scenario);
    expect(heads.map((head) => head.name)).toEqual(["整體", "結構", "情緒"]);
    expect(strongestLink(scenario, "t04", 0).tokenId).toBe("t06");
    expect(strongestLink(scenario, "t04", 1).tokenId).toBe("t03");
    expect(mergeGroup(scenario, "t04", 1)).toEqual(["t04", "t03", "t05"]);
  });

  it("measures beam strength without the star's pull on itself", () => {
    const links = linksFrom(scenario, "t04");
    expect(links.some((link) => link.tokenId === "t04")).toBe(false);
    expect(links.reduce((sum, link) => sum + link.weight, 0)).toBeCloseTo(1);
  });

  it("walks 磁星 → 拉遠 → 注意力 → 注入 → every star → next token, each step only in its turn", () => {
    let state = sceneState("vector");
    expect(state.gravity).toMatchObject({ phase: "magnet", magnet: 0, visited: [], energy: null, picked: "" });
    expect(experienceReducer(state, { type: "GRAVITY_ZOOM_OUT", scenario })).toBe(state); // no magnet tried yet
    state = experienceReducer(state, { type: "GRAVITY_MAGNET_VISITED", tokenId: "t04" });
    expect(experienceReducer(state, { type: "GRAVITY_MAGNET_VISITED", tokenId: "t04" })).toBe(state); // once per token
    state = experienceReducer(state, { type: "GRAVITY_MAGNET_TURN", scenario, delta: -1 });
    expect(state.gravity.magnet).toBe(4); // the knob wraps around
    state = experienceReducer(state, { type: "GRAVITY_MAGNET_VISITED", tokenId: "t03" });
    expect(experienceReducer(state, { type: "GRAVITY_ZOOM_OUT", scenario })).toBe(state); // two of three
    state = experienceReducer(state, { type: "GRAVITY_MAGNET_VISITED", tokenId: "t02" });
    expect(experienceReducer(state, { type: "GRAVITY_FOCUS_START" })).toBe(state);
    state = experienceReducer(state, { type: "GRAVITY_ZOOM_OUT", scenario });
    expect(state.gravity.phase).toBe("galaxy");
    expect(experienceReducer(state, { type: "GRAVITY_MAGNET_TURN", scenario, delta: 1 })).toBe(state); // knob is dead after 拉遠
    state = experienceReducer(state, { type: "GRAVITY_FOCUS_START" });
    expect(state.gravity.phase).toBe("focus");
    expect(experienceReducer(state, { type: "GRAVITY_PREDICT", scenario })).toBe(state);
    state = experienceReducer(state, { type: "GRAVITY_INJECT", scenario, energy: { t04: 0.5, t05: 0.4, t99: 0.1 } });
    expect(state.gravity).toMatchObject({ phase: "injected", reading: "心裡那一個、被想念的人" });
    expect(state.gravity.energy).not.toHaveProperty("t99");
    expect(state.gravity.score!.match).toBeGreaterThan(0.5);
    state = experienceReducer(state, { type: "GRAVITY_ALL_QUERY" });
    state = experienceReducer(state, { type: "GRAVITY_PREDICT", scenario });
    expect(state.gravity).toMatchObject({ phase: "predicted", picked: scenario.answer.tokens[0] });
  });
});

describe("station 4 output hand-off", () => {
  it("checks the question: not blank, at most 20 characters", () => {
    expect(questionProblem("   ")).not.toBeNull();
    expect(questionProblem("一".repeat(21))).not.toBeNull();
    expect(questionProblem("一".repeat(20))).toBeNull();
  });

  it("submits once, when the question is valid and the marble is in, in either order", () => {
    let state = sceneState("output");
    state = experienceReducer(state, { type: "OUTPUT_MARBLE_IN" });
    expect(state.output).toMatchObject({ marbleIn: true, sent: false });
    expect(experienceReducer(state, { type: "OUTPUT_MARBLE_IN" })).toBe(state);
    state = experienceReducer(state, { type: "OUTPUT_SET_QUESTION", text: "一".repeat(21), via: "typed" });
    expect(state.output.sent).toBe(false);
    state = experienceReducer(state, { type: "OUTPUT_SET_QUESTION", text: " 人可以真正忘記一件事嗎？ ", via: "typed" });
    expect(state.output).toMatchObject({ sent: true, question: "人可以真正忘記一件事嗎？" });
    expect(experienceReducer(state, { type: "OUTPUT_SET_QUESTION", text: "改掉", via: "typed" })).toBe(state);

    let other = sceneState("output");
    other = experienceReducer(other, { type: "OUTPUT_SET_QUESTION", text: "長大以後，夢想會消失嗎？", via: "card" });
    expect(other.output.sent).toBe(false);
    other = experienceReducer(other, { type: "OUTPUT_MARBLE_IN" });
    expect(other.output).toMatchObject({ sent: true, via: "card" });
  });

  it("lets the next visitor in only after the question was handed on", () => {
    let state = sceneState("output");
    expect(experienceReducer(state, { type: "REQUEST_RESTART" })).toBe(state);
    state = experienceReducer(state, { type: "OUTPUT_SET_QUESTION", text: "為什麼會想家？", via: "typed" });
    state = experienceReducer(state, { type: "OUTPUT_MARBLE_IN" });
    state = experienceReducer(state, { type: "REQUEST_RESTART" });
    expect(state).toMatchObject({ scene: "output", scenePhase: "exiting", transitionMode: "restart", transitionTarget: "input" });
  });
});

describe("station 3 pump generation", () => {
  it("starts with an empty answer line: every word comes out of the pump", () => {
    const state = sceneState("generation");
    expect(state.generation).toMatchObject({ pumpCount: 0, releasedCount: 0, appendedCount: 0, complete: false });
    expect(selectVisibleAnswer(state, scenario)).toBe("");
  });

  it("releases one bubble per pump and appends tokens only when bubbles pop", () => {
    let state = sceneState("generation");
    const meta = metaOf(state);
    state = experienceReducer(state, { type: "GENERATION_PUMP", scenario, meta });
    state = experienceReducer(state, { type: "GENERATION_PUMP", scenario, meta });
    expect(state.generation).toMatchObject({ pumpCount: 2, releasedCount: 2, appendedCount: 0 });
    expect(selectVisibleAnswer(state, scenario)).toBe("");
    state = experienceReducer(state, { type: "GENERATION_BUBBLE_POP", index: 0, scenario, meta });
    expect(selectVisibleAnswer(state, scenario)).toBe(scenario.answer.tokens[0]);
    const unreleased = experienceReducer(state, { type: "GENERATION_BUBBLE_POP", index: 5, scenario, meta });
    expect(unreleased).toBe(state);
  });

  it("stops when pumping stops and finishes the exact answer after the last token", () => {
    let state = sceneState("generation");
    const meta = metaOf(state);
    const total = scenario.answer.tokens.length;
    for (let index = 0; index < total + 3; index += 1) state = experienceReducer(state, { type: "GENERATION_PUMP", scenario, meta });
    expect(state.generation.releasedCount).toBe(total);
    expect(selectAnswer(state, scenario)).toBeNull();
    for (let index = 0; index < total; index += 1) state = experienceReducer(state, { type: "GENERATION_BUBBLE_POP", index, scenario, meta });
    expect(state.generation.complete).toBe(true);
    expect(selectAnswer(state, scenario)?.fullAnswer).toBe(scenario.answer.tokens.join(""));
  });

  it("ignores stale pump callbacks from an earlier run or scene", () => {
    const state = sceneState("generation");
    const stale = experienceReducer(state, { type: "GENERATION_PUMP", scenario, meta: { runId: state.runId - 1, sceneInstanceId: state.sceneInstanceId } });
    expect(stale).toBe(state);
    const reset = experienceReducer(state, { type: "RESET_EXPERIENCE" });
    expect(reset.runId).toBe(state.runId + 1);
    expect(reset.scene).toBe("input");
    expect(reset.generation.pumpCount).toBe(0);
  });
});

describe("station title cards", () => {
  afterEach(() => configureCards(false));

  it("shows an intro card when a station is ready and holds the next station behind an outro card", () => {
    configureCards(true);
    let state = createInitialState(scenario.id);
    // The intro card is up before the station finishes entering, so its screen never shows first.
    expect(state.card).toEqual({ kind: "intro", scene: "input" });
    state = finishEntry(state);
    expect(state.card).toEqual({ kind: "intro", scene: "input" });
    state = experienceReducer(state, { type: "CARD_DONE" });
    expect(state.card).toBeNull();
    state = experienceReducer(state, { type: "REQUEST_TRANSITION", target: "tokenization" });
    expect(state.card).toEqual({ kind: "outro", scene: "input", target: "tokenization" });
    expect(state.scenePhase).toBe("ready");
    expect(experienceReducer(state, { type: "REQUEST_TRANSITION", target: "tokenization" })).toBe(state);
    state = experienceReducer(state, { type: "CARD_DONE" });
    expect(state.card).toBeNull();
    expect(state.scenePhase).toBe("exiting");
    expect(state.transitionTarget).toBe("tokenization");
    state = experienceReducer(state, { type: "TRANSITION_SWAP", target: "tokenization", transitionId: state.transitionId!, meta: metaOf(state) });
    expect(state.scene).toBe("tokenization");
    expect(state.card).toEqual({ kind: "intro", scene: "tokenization" });
  });

  it("has an intro card on every one of the five stations, and none when cards are off", () => {
    configureCards(true);
    for (const scene of ["input", "tokenization", "vector", "generation", "output"] as const) {
      expect(sceneState(scene).card).toEqual({ kind: "intro", scene });
    }
    configureCards(false);
    expect(finishEntry(createInitialState(scenario.id)).card).toBeNull();
  });
});

describe("presenter and restart", () => {
  it("injects a complete safe path for downstream presenter jumps", () => {
    const state = experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene: "output", scenario });
    expect(state.generation.complete).toBe(true);
    expect(state.gravity).toMatchObject({ phase: "predicted", reading: "心裡那一個、被想念的人", picked: "想念" });
    expect(state.gravity.visited).toHaveLength(5);
    expect(selectAnswer(state, scenario)?.answerId).toBe(scenario.answer.id);
  });

  it("uses the short restart transition after the hand-off while emergency reset invalidates it immediately", () => {
    let state = sceneState("output");
    state = experienceReducer(state, { type: "OUTPUT_SET_QUESTION", text: "為什麼會想家？", via: "typed" });
    state = experienceReducer(state, { type: "OUTPUT_MARBLE_IN" });
    state = experienceReducer(state, { type: "REQUEST_RESTART" });
    expect(state).toMatchObject({ scene: "output", scenePhase: "exiting", transitionMode: "restart", transitionVisualPhase: "locking" });
    const transitionId = state.transitionId!;
    const reset = experienceReducer(state, { type: "RESET_EXPERIENCE" });
    expect(reset).toMatchObject({ scene: "input", scenePhase: "entering", transitionMode: "entry", transitionVisualPhase: "blackHold" });
    expect(reset.output.sent).toBe(false);
    const stale = experienceReducer(reset, { type: "TRANSITION_VISUAL_PHASE", phase: "coreReady", transitionId, meta: { runId: state.runId, sceneInstanceId: state.sceneInstanceId } });
    expect(stale).toBe(reset);
  });
});
