import { afterEach, describe, expect, it } from "vitest";
import rawScenario from "../data/scenario.json";
import { validateScenario } from "../data/validateScenario";
import { configureCards, createInitialState, experienceReducer, type ExperienceState } from "../app/experienceReducer";
import { selectAnswer, selectVisibleAnswer } from "../app/selectors";
import { isAligned, nearestWords } from "../data/vectorSpace";
import { linksFrom, strongestLink } from "../data/attention";

const scenario = validateScenario(rawScenario);

function finishEntry(state: ExperienceState): ExperienceState {
  if (state.transitionId === null) return state;
  return experienceReducer(state, { type: "TRANSITION_READY", transitionId: state.transitionId, meta: { runId: state.runId, sceneInstanceId: state.sceneInstanceId } });
}

function sceneState(scene: "attention" | "generation"): ExperienceState {
  return finishEntry(experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene, scenario }));
}

function metaOf(state: ExperienceState) {
  return { runId: state.runId, sceneInstanceId: state.sceneInstanceId };
}

describe("station 2 star field", () => {
  function vectorState(): ExperienceState {
    return finishEntry(experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene: "vector", scenario }));
  }

  it("refuses to lock until the asked-for token is turned into the aiming band", () => {
    let state = vectorState();
    const target = scenario.vectorSpace.lockOrder[0];
    expect(isAligned(scenario.vectorSpace.tokenPositions[target], state.vector.angle)).toBe(false);
    expect(experienceReducer(state, { type: "VECTOR_LOCK", scenario })).toBe(state);
    let turns = 0;
    while (!isAligned(scenario.vectorSpace.tokenPositions[target], state.vector.angle) && turns < 80) {
      state = experienceReducer(state, { type: "VECTOR_ROTATE", delta: 0.12 });
      turns += 1;
    }
    expect(turns).toBeLessThan(80);
    state = experienceReducer(state, { type: "VECTOR_LOCK", scenario });
    expect(state.vector.lockedTokenIds).toEqual([target]);
  });

  it("links a locked word to its nearest stars, with the far-away 黑洞 never among them", () => {
    for (const id of scenario.vectorSpace.lockOrder) {
      const near = nearestWords(scenario, id).map((word) => word.text);
      expect(near).toHaveLength(scenario.vectorSpace.neighborCount);
      expect(near).not.toContain("黑洞");
    }
    expect(nearestWords(scenario, "t04").map((word) => word.text)).toEqual(["記憶", "距離", "愛"]);
  });
});

describe("station 3 attention guessing", () => {
  const keywords = scenario.attention.keywordTokenIds;

  it("records a guess, reveals the strongest link, then moves to the next word until all are found", () => {
    let state = sceneState("attention");
    expect(state.attention).toMatchObject({ round: 0, revealed: false, complete: false });
    // The focus word cannot be its own guess.
    expect(experienceReducer(state, { type: "ATTENTION_GUESS", scenario, tokenId: keywords[0] })).toBe(state);
    expect(experienceReducer(state, { type: "ATTENTION_NEXT", scenario })).toBe(state);
    state = experienceReducer(state, { type: "ATTENTION_GUESS", scenario, tokenId: "t03" });
    expect(state.attention.revealed).toBe(true);
    expect(state.attention.guesses[0]).toMatchObject({ focusId: "t04", guessId: "t03", strongestId: "t06", correct: false });
    expect(experienceReducer(state, { type: "ATTENTION_GUESS", scenario, tokenId: "t06" })).toBe(state);
    state = experienceReducer(state, { type: "ATTENTION_NEXT", scenario });
    expect(state.attention).toMatchObject({ round: 1, revealed: false });
    state = experienceReducer(state, { type: "ATTENTION_GUESS", scenario, tokenId: "t04" });
    expect(state.attention.guesses[1]).toMatchObject({ focusId: "t01", strongestId: "t04", correct: true });
    state = experienceReducer(state, { type: "ATTENTION_NEXT", scenario });
    state = experienceReducer(state, { type: "ATTENTION_GUESS", scenario, tokenId: "t04" });
    state = experienceReducer(state, { type: "ATTENTION_NEXT", scenario });
    expect(state.attention.complete).toBe(true);
    expect(state.attention.guesses.map((guess) => guess.strongestId)).toEqual(["t06", "t04", "t04"]);
  });

  it("measures link strength without the word's look at itself", () => {
    const links = linksFrom(scenario, "t04");
    expect(links.some((link) => link.tokenId === "t04")).toBe(false);
    expect(links.reduce((sum, link) => sum + link.weight, 0)).toBeCloseTo(1);
    expect(strongestLink(scenario, "t04")).toMatchObject({ text: "人", tokenId: "t06" });
  });
});

describe("station 4 pump generation", () => {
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

  it("has no cards on the summary and none when cards are off", () => {
    configureCards(true);
    const summary = finishEntry(experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene: "summary", scenario }));
    expect(summary.card).toBeNull();
    configureCards(false);
    expect(finishEntry(createInitialState(scenario.id)).card).toBeNull();
  });
});

describe("presenter and restart", () => {
  it("injects a complete safe path for downstream presenter jumps", () => {
    const state = experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene: "summary", scenario });
    expect(state.generation.complete).toBe(true);
    expect(selectAnswer(state, scenario)?.answerId).toBe(scenario.answer.id);
  });

  it("uses the short restart transition for Summary while emergency reset invalidates it immediately", () => {
    let state = finishEntry(experienceReducer(createInitialState(scenario.id), { type: "LOAD_PRESENTER_FIXTURE", scene: "summary", scenario }));
    state = experienceReducer(state, { type: "REQUEST_SUMMARY_RESTART" });
    expect(state).toMatchObject({ scene: "summary", scenePhase: "exiting", transitionMode: "restart", transitionVisualPhase: "locking" });
    const transitionId = state.transitionId!;
    const reset = experienceReducer(state, { type: "RESET_EXPERIENCE" });
    expect(reset).toMatchObject({ scene: "input", scenePhase: "entering", transitionMode: "entry", transitionVisualPhase: "blackHold" });
    const stale = experienceReducer(reset, { type: "TRANSITION_VISUAL_PHASE", phase: "coreReady", transitionId, meta: { runId: state.runId, sceneInstanceId: state.sceneInstanceId } });
    expect(stale).toBe(reset);
  });
});
