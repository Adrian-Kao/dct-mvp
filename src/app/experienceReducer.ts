import { buildDefaultAvatar, type Avatar } from "../data/avatar";
import { bestKey, focusSetup, lightsFor, readEnergy, roundTokens } from "../data/starGravity";
import { questionProblem } from "../data/questionChain";
import type { ScenarioFixture } from "../data/scenarioTypes";
import type { TransitionMode, TransitionVisualPhase } from "../motion/transitionTypes";
import type { SceneId } from "./sceneOrder";

export type InputSource = "user" | "presenter" | "autoplay";

export interface ExperienceState {
  scenarioId: string;
  runId: number;
  sceneInstanceId: number;
  scene: SceneId;
  scenePhase: "entering" | "ready" | "exiting";
  transitionId: number | null;
  transitionTarget: SceneId | null;
  transitionMode: TransitionMode | null;
  transitionVisualPhase: TransitionVisualPhase;
  /** Station 0: the visitor's virtual image. Node coordinates only, cleared on every reset. */
  avatar: Avatar | null;
  /**
   * Station 2 (Vectorize × Attention) · 星團引力: a glowing round pad. The cut tokens drop into its middle one
   * at a time; for each, the outer-ring segments holding the answer words it pushes toward light up, and the
   * visitor hits them. Then every token lights the ring at once, and the next token is drawn.
   */
  gravity: {
    /** fall: tokens dropping onto the pad · pulse: one token per round, hit the lit ring · everyone: all tokens at once · predicted: next token drawn. */
    phase: "fall" | "pulse" | "everyone" | "predicted";
    /** The round being played (an index into the input tokens); the token count when every round is over. */
    round: number;
    /** Lit segments hit, as "tokenId:word". */
    hits: string[];
    /** Hits on segments that were not lit. */
    misses: number;
    /** What the target token reads as in the sentence, e.g. 被想念的人. Empty until the attention reveal. */
    reading: string;
    /** The next token drawn from the candidates (the answer's first token). Empty until then. */
    picked: string;
    source: InputSource;
  };
  /** Station 3: each pump releases one bubble; each popped bubble appends one answer token. */
  generation: {
    pumpCount: number;
    releasedCount: number;
    appendedCount: number;
    complete: boolean;
  };
  /** Station 4: the visitor, a user again, writes a question and drops the marble to hand it on. */
  output: {
    question: string;
    via: "typed" | "card" | null;
    /** The marble went through the drop switch (it may arrive before the question is valid). */
    marbleIn: boolean;
    /** Submitted exactly once, when the question is valid and the marble is in. */
    sent: boolean;
  };
  /**
   * The black title card shown when a station starts (intro) or after its "next" button (outro).
   * While an outro is up the transition waits; it starts when the card is dismissed.
   */
  card: StationCardState | null;
  settings: {
    quality: "low" | "medium" | "high";
    reducedMotion: boolean;
    presenterOpen: boolean;
  };
}

export interface StationCardState {
  kind: "intro" | "outro";
  scene: SceneId;
  /** Outro only: where the visitor goes next. */
  target?: SceneId;
}

export type GuardMeta = { runId: number; sceneInstanceId: number };

export type ExperienceAction =
  | { type: "AVATAR_SET"; avatar: Avatar }
  | { type: "GRAVITY_EXPLODED" }
  | { type: "GRAVITY_HIT"; scenario: ScenarioFixture; word: string }
  | { type: "GRAVITY_NEXT_ROUND"; scenario: ScenarioFixture }
  | { type: "GRAVITY_ALL_QUERY"; scenario: ScenarioFixture }
  | { type: "GRAVITY_PREDICT"; scenario: ScenarioFixture }
  | { type: "OUTPUT_SET_QUESTION"; text: string; via: "typed" | "card" }
  | { type: "OUTPUT_MARBLE_IN" }
  | { type: "GENERATION_PUMP"; scenario: ScenarioFixture; meta: GuardMeta }
  | { type: "GENERATION_BUBBLE_POP"; index: number; scenario: ScenarioFixture; meta: GuardMeta }
  | { type: "REQUEST_TRANSITION"; target: SceneId }
  | { type: "REQUEST_RESTART" }
  | { type: "CARD_DONE" }
  | { type: "TRANSITION_VISUAL_PHASE"; phase: TransitionVisualPhase; transitionId: number; meta: GuardMeta }
  | { type: "TRANSITION_SWAP"; target: SceneId; transitionId: number; meta: GuardMeta }
  | { type: "TRANSITION_READY"; transitionId: number; meta: GuardMeta }
  | { type: "RESET_EXPERIENCE" }
  | { type: "LOAD_PRESENTER_FIXTURE"; scene: SceneId; scenario: ScenarioFixture }
  | { type: "REPLAY_SCENE"; scenario: ScenarioFixture }
  | { type: "SET_QUALITY"; quality: ExperienceState["settings"]["quality"] }
  | { type: "SET_REDUCED_MOTION"; reducedMotion: boolean }
  | { type: "TOGGLE_PRESENTER"; open?: boolean };

/** Scenes that get a black title card when they start and when they end. */
const CARD_SCENES: SceneId[] = ["input", "tokenization", "vector", "generation", "output"];
let cardsEnabled = false;

/** Title cards are on in the exhibition and off by default (unit tests, browser automation). */
export function configureCards(enabled: boolean): void {
  cardsEnabled = enabled;
}

/** The intro card that covers a station from the moment it swaps in, so its screen never flashes first. */
function introCard(scene: SceneId): StationCardState | null {
  return cardsEnabled && CARD_SCENES.includes(scene) ? { kind: "intro", scene } : null;
}

function emptyGravity(source: InputSource = "user"): ExperienceState["gravity"] {
  return { phase: "fall", round: 0, hits: [], misses: 0, reading: "", picked: "", source };
}

/** Every token has had its round. */
export function roundsDone(scenario: ScenarioFixture, round: number): boolean {
  return round >= roundTokens(scenario).length;
}

/** What the target token reads as in the sentence: by the token it pays most attention to. */
function readingFor(scenario: ScenarioFixture): string {
  const setup = focusSetup(scenario);
  return readEnergy(setup, { [bestKey(scenario, setup.targetId)]: 1 });
}

/** Presenter jumps past station 2: every round played with every lit segment hit, the next token drawn. */
function completeGravity(scenario: ScenarioFixture, source: InputSource): ExperienceState["gravity"] {
  const rounds = roundTokens(scenario);
  const hits = rounds.flatMap((id) => lightsFor(scenario, id).map((light) => `${id}:${light.word}`));
  return { phase: "predicted", round: rounds.length, hits, misses: 0, reading: readingFor(scenario), picked: scenario.answer.tokens[0], source };
}

function emptyOutput(): ExperienceState["output"] {
  return { question: "", via: null, marbleIn: false, sent: false };
}

/** Send once the question is valid and the marble is in, in whichever order they arrive. */
function settleOutput(output: ExperienceState["output"]): ExperienceState["output"] {
  return !output.sent && output.marbleIn && questionProblem(output.question) === null ? { ...output, question: output.question.trim(), sent: true } : output;
}

/** Station 3 starts with an empty answer line; every word comes out of the pump. */
function emptyGeneration(): ExperienceState["generation"] {
  return { pumpCount: 0, releasedCount: 0, appendedCount: 0, complete: false };
}

function completeGeneration(scenario: ScenarioFixture): ExperienceState["generation"] {
  const total = scenario.answer.tokens.length;
  return { pumpCount: total, releasedCount: total, appendedCount: total, complete: true };
}

export function createInitialState(scenarioId: string, reducedMotion = false): ExperienceState {
  return {
    scenarioId,
    runId: 1,
    sceneInstanceId: 1,
    scene: "input",
    scenePhase: "entering",
    transitionId: 1001,
    transitionTarget: "input",
    transitionMode: "entry",
    transitionVisualPhase: "blackHold",
    avatar: null,
    card: introCard("input"),
    gravity: emptyGravity(),
    generation: emptyGeneration(),
    output: emptyOutput(),
    settings: { quality: "medium", reducedMotion, presenterOpen: false },
  };
}

function startTransition(state: ExperienceState, target: SceneId): ExperienceState {
  return {
    ...state,
    scenePhase: "exiting",
    transitionId: state.sceneInstanceId + state.runId * 1000,
    transitionTarget: target,
    transitionMode: "scene",
    transitionVisualPhase: "locking",
  };
}

function gravityReady(state: ExperienceState, phase: ExperienceState["gravity"]["phase"]): boolean {
  return state.scene === "vector" && state.scenePhase === "ready" && state.gravity.phase === phase;
}

function validMeta(state: ExperienceState, meta: GuardMeta): boolean {
  return state.runId === meta.runId && state.sceneInstanceId === meta.sceneInstanceId;
}

export function experienceReducer(state: ExperienceState, action: ExperienceAction): ExperienceState {
  switch (action.type) {
    case "AVATAR_SET":
      if (state.scene !== "input" || state.scenePhase !== "ready") return state;
      return { ...state, avatar: action.avatar };
    case "GRAVITY_EXPLODED": // The tokens landed on the pad: the first round starts.
      if (!gravityReady(state, "fall")) return state;
      return { ...state, gravity: { ...state.gravity, phase: "pulse", round: 0 } };
    case "GRAVITY_HIT": { // A hand hit a ring segment during a round.
      if (!gravityReady(state, "pulse") || roundsDone(action.scenario, state.gravity.round)) return state;
      const tokenId = roundTokens(action.scenario)[state.gravity.round];
      const lit = lightsFor(action.scenario, tokenId).some((light) => light.word === action.word);
      if (!lit) return { ...state, gravity: { ...state.gravity, misses: state.gravity.misses + 1, source: "user" } };
      const key = `${tokenId}:${action.word}`;
      if (state.gravity.hits.includes(key)) return state;
      return { ...state, gravity: { ...state.gravity, hits: [...state.gravity.hits, key], source: "user" } };
    }
    case "GRAVITY_NEXT_ROUND": // The lights faded: the next token drops in.
      if (!gravityReady(state, "pulse") || roundsDone(action.scenario, state.gravity.round)) return state;
      return { ...state, gravity: { ...state.gravity, round: state.gravity.round + 1 } };
    case "GRAVITY_ALL_QUERY": // Every token at once, with several heads in parallel.
      if (!gravityReady(state, "pulse") || !roundsDone(action.scenario, state.gravity.round)) return state;
      return { ...state, gravity: { ...state.gravity, phase: "everyone", reading: readingFor(action.scenario) } };
    case "GRAVITY_PREDICT": // From the last token: the next token's candidates, and one drawn.
      if (!gravityReady(state, "everyone")) return state;
      return { ...state, gravity: { ...state.gravity, phase: "predicted", picked: action.scenario.answer.tokens[0] } };
    case "OUTPUT_SET_QUESTION":
      if (state.scene !== "output" || state.scenePhase !== "ready" || state.output.sent) return state;
      return { ...state, output: settleOutput({ ...state.output, question: action.text, via: action.via }) };
    case "OUTPUT_MARBLE_IN": // The marble rolled through the drop switch. One marble, one hand-off.
      if (state.scene !== "output" || state.scenePhase !== "ready" || state.output.sent || state.output.marbleIn) return state;
      return { ...state, output: settleOutput({ ...state.output, marbleIn: true }) };
    case "GENERATION_PUMP": { // One press of the station 3 pump releases one bubble.
      if (!validMeta(state, action.meta) || state.scene !== "generation" || state.scenePhase !== "ready" || state.generation.complete) return state;
      if (state.generation.releasedCount >= action.scenario.answer.tokens.length) return state;
      return { ...state, generation: { ...state.generation, pumpCount: state.generation.pumpCount + 1, releasedCount: state.generation.releasedCount + 1 } };
    }
    case "GENERATION_BUBBLE_POP": { // A bubble reached the surface: its token joins the answer, in order.
      if (!validMeta(state, action.meta) || state.scene !== "generation" || state.scenePhase !== "ready" || state.generation.complete) return state;
      if (action.index < state.generation.appendedCount || action.index >= state.generation.releasedCount) return state;
      const appendedCount = action.index + 1;
      return { ...state, generation: { ...state.generation, appendedCount, complete: appendedCount >= action.scenario.answer.tokens.length } };
    }
    case "REQUEST_TRANSITION":
      if (state.scenePhase !== "ready" || state.transitionId !== null || state.card !== null || action.target === state.scene) return state;
      if (cardsEnabled && CARD_SCENES.includes(state.scene)) return { ...state, card: { kind: "outro", scene: state.scene, target: action.target } };
      return startTransition(state, action.target);
    case "CARD_DONE": {
      const card = state.card;
      if (!card) return state;
      const cleared = { ...state, card: null };
      if (card.kind === "intro") return cleared;
      return card.target && state.scenePhase === "ready" ? startTransition(cleared, card.target) : cleared;
    }
    case "REQUEST_RESTART": // The question has been handed on: the next visitor can step up to the entrance.
      if (state.scene !== "output" || !state.output.sent || state.scenePhase !== "ready" || state.transitionId !== null) return state;
      return {
        ...state,
        scenePhase: "exiting",
        transitionId: state.sceneInstanceId + state.runId * 1000,
        transitionTarget: "input",
        transitionMode: "restart",
        transitionVisualPhase: "locking",
      };
    case "TRANSITION_VISUAL_PHASE":
      if (!validMeta(state, action.meta) || state.transitionId !== action.transitionId) return state;
      return { ...state, transitionVisualPhase: action.phase };
    case "TRANSITION_SWAP":
      if (!validMeta(state, action.meta) || state.transitionMode !== "scene" || state.transitionId !== action.transitionId || state.transitionTarget !== action.target || state.scenePhase !== "exiting") return state;
      return { ...state, scene: action.target, sceneInstanceId: state.sceneInstanceId + 1, scenePhase: "entering", transitionVisualPhase: "blackSwap", card: introCard(action.target) };
    case "TRANSITION_READY":
      if (state.runId !== action.meta.runId || state.sceneInstanceId !== action.meta.sceneInstanceId || state.transitionId !== action.transitionId || state.scenePhase !== "entering") return state;
      return {
        ...state,
        scenePhase: "ready",
        transitionId: null,
        transitionTarget: null,
        transitionMode: null,
        transitionVisualPhase: "idle",
      };
    case "RESET_EXPERIENCE": {
      const fresh = createInitialState(state.scenarioId, state.settings.reducedMotion);
      const runId = state.runId + 1;
      const sceneInstanceId = state.sceneInstanceId + 1;
      return { ...fresh, runId, sceneInstanceId, transitionId: runId * 1000 + sceneInstanceId, settings: { ...state.settings, presenterOpen: false } };
    }
    case "LOAD_PRESENTER_FIXTURE": {
      const needsGravity = action.scene === "generation" || action.scene === "output";
      const needsAnswer = action.scene === "output";
      return {
        ...state,
        runId: state.runId + 1,
        sceneInstanceId: state.sceneInstanceId + 1,
        scene: action.scene,
        scenePhase: "entering",
        transitionId: (state.runId + 1) * 1000 + state.sceneInstanceId + 1,
        transitionTarget: action.scene,
        transitionMode: "entry",
        transitionVisualPhase: "blackHold",
        card: introCard(action.scene),
        avatar: action.scene === "input" ? null : (state.avatar ?? buildDefaultAvatar()),
        gravity: needsGravity ? completeGravity(action.scenario, "presenter") : emptyGravity("presenter"),
        generation: needsAnswer ? completeGeneration(action.scenario) : emptyGeneration(),
        output: emptyOutput(),
        settings: { ...state.settings, presenterOpen: false },
      };
    }
    case "REPLAY_SCENE": {
      const gravity = state.scene === "vector" ? emptyGravity(state.gravity.source) : state.gravity;
      const avatar = state.scene === "input" ? null : state.avatar;
      const generation = state.scene === "generation" ? emptyGeneration() : state.generation;
      const output = state.scene === "output" ? emptyOutput() : state.output;
      const runId = state.runId + 1;
      const sceneInstanceId = state.sceneInstanceId + 1;
      return { ...state, runId, sceneInstanceId, scenePhase: "entering", transitionId: runId * 1000 + sceneInstanceId, transitionTarget: state.scene, transitionMode: "entry", transitionVisualPhase: "blackHold", card: introCard(state.scene), avatar, gravity, generation, output, settings: { ...state.settings, presenterOpen: false } };
    }
    case "SET_QUALITY":
      return { ...state, settings: { ...state.settings, quality: action.quality } };
    case "SET_REDUCED_MOTION":
      return { ...state, settings: { ...state.settings, reducedMotion: action.reducedMotion } };
    case "TOGGLE_PRESENTER":
      return { ...state, settings: { ...state.settings, presenterOpen: action.open ?? !state.settings.presenterOpen } };
    default:
      return state;
  }
}
