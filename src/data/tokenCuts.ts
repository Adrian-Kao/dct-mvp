import type { ScenarioFixture } from "./scenarioTypes";

/**
 * Station 1 "切西瓜": the visitor slashes wherever they like, but the sentence only splits at
 * the cut points the tokenizer decided. Offsets count characters from the start of the question.
 */
export function sentenceChars(scenario: ScenarioFixture): string[] {
  return scenario.inputTokens.flatMap((token) => Array.from(token.text));
}

/** Character offsets of the real cuts, e.g. 為什麼｜人｜會… → [3, 4, 5, 7, 9, 10]. */
export function cutOffsets(scenario: ScenarioFixture): number[] {
  const offsets: number[] = [];
  let position = 0;
  scenario.inputTokens.slice(0, -1).forEach((token) => {
    position += Array.from(token.text).length;
    offsets.push(position);
  });
  return offsets;
}

/** The real cut nearest to where the blade went, among the ones not cut yet. Ties go to the left one. */
export function snapCut(desired: number, cuts: number[], done: number[]): number | null {
  let best: number | null = null;
  for (const cut of cuts) {
    if (done.includes(cut)) continue;
    if (best === null || Math.abs(cut - desired) < Math.abs(best - desired)) best = cut;
  }
  return best;
}

/** A token falls off once both of its edges are cut (the sentence ends count as cut). */
export function freedTokenIndexes(scenario: ScenarioFixture, done: number[]): number[] {
  const cuts = cutOffsets(scenario);
  const total = sentenceChars(scenario).length;
  const freed: number[] = [];
  scenario.inputTokens.forEach((_, index) => {
    const start = index === 0 ? 0 : cuts[index - 1];
    const end = index === cuts.length ? total : cuts[index];
    const leftCut = start === 0 || done.includes(start);
    const rightCut = end === total || done.includes(end);
    if (leftCut && rightCut) freed.push(index);
  });
  return freed;
}

/** Where the blade crossed the sentence: on the seam between two characters, or through a character. */
export type SlashHit = { kind: "seam"; boundary: number } | { kind: "char"; index: number } | { kind: "outside" };

export type SlashOutcome =
  | { result: "cut"; cut: number; message: string }
  | { result: "bounce"; message: string; tokenIndex: number | null };

const pair = (chars: string[], offset: number) => `「${chars.slice(Math.max(0, offset - 2), offset).join("")}｜${chars.slice(offset, offset + 2).join("")}」`;

function tokenIndexAt(scenario: ScenarioFixture, charIndex: number): number {
  let position = 0;
  return scenario.inputTokens.findIndex((token) => {
    position += Array.from(token.text).length;
    return charIndex < position;
  });
}

/**
 * Only a blade that lands on a real tokenizer seam splits the sentence. A blade through the middle
 * of a character, or on the seam inside one token (想｜念), bounces off and the visitor is told why.
 */
/**
 * `direction` is the swing asked for during this fall: one direction for the whole throw, the next one
 * only once the sentence has landed and is thrown again.
 */
export function resolveSlash(scenario: ScenarioFixture, hit: SlashHit, done: number[], angle?: number, direction: SwingDirection = cutDirection(0)): SlashOutcome {
  const chars = sentenceChars(scenario);
  const cuts = cutOffsets(scenario);
  const next = snapCut(hit.kind === "seam" ? hit.boundary : hit.kind === "char" ? hit.index + 0.5 : 0, cuts, done);
  const tip = next === null ? "" : `試試${pair(chars, next)}這條縫。`;
  if (hit.kind === "outside") return { result: "bounce", tokenIndex: null, message: `刀沒有劃過句子。${tip}` };
  if (hit.kind === "char") {
    const tokenIndex = tokenIndexAt(scenario, hit.index);
    return { result: "bounce", tokenIndex, message: `彈開了！刀落在「${chars[hit.index]}」字中間，一個字本身切不開。${tip}` };
  }
  if (cuts.includes(hit.boundary)) {
    if (done.includes(hit.boundary)) return { result: "bounce", tokenIndex: null, message: `${pair(chars, hit.boundary)}已經切開了。${tip}` };
    const want = direction;
    if (angle !== undefined && !matchesDirection(angle, want)) {
      return { result: "bounce", tokenIndex: null, message: `方向不對！看畫面中間的箭頭，這一輪要${DIRECTIONS[want].label} ${DIRECTIONS[want].arrow} 揮。` };
    }
    return { result: "cut", cut: hit.boundary, message: `切中了！${pair(chars, hit.boundary)}正是 tokenizer 的切點。` };
  }
  const tokenIndex = tokenIndexAt(scenario, hit.boundary);
  const token = scenario.inputTokens[tokenIndex]?.text ?? "";
  return { result: "bounce", tokenIndex, message: `彈開了！模型不是照意思切，而是照它學過的片段切：「${token}」是同一塊 token。${tip}` };
}

/**
 * Every swing has a direction, shown by one big arrow in the middle of the arena, like the swing
 * prompts in a slicing game. The text lies flat, so every direction crosses it: straight down/up or on
 * a slant. Angles are screen degrees (x right, y down): 90 is straight down.
 */
export const DIRECTIONS = {
  down: { arrow: "↓", angle: 90, label: "往下" },
  "down-right": { arrow: "↘", angle: 45, label: "往右下" },
  up: { arrow: "↑", angle: -90, label: "往上" },
  "down-left": { arrow: "↙", angle: 135, label: "往左下" },
  "up-right": { arrow: "↗", angle: -45, label: "往右上" },
  "up-left": { arrow: "↖", angle: -135, label: "往左上" },
} as const;
export type SwingDirection = keyof typeof DIRECTIONS;
const DIRECTION_ORDER = Object.keys(DIRECTIONS) as SwingDirection[];
/** How far (degrees) a swing may stray from its arrow and still count. */
export const DIRECTION_TOLERANCE = 40;

/** The direction asked for during the n-th throw (it stays the same until the sentence lands). */
export function cutDirection(throwIndex: number): SwingDirection {
  return DIRECTION_ORDER[((throwIndex % DIRECTION_ORDER.length) + DIRECTION_ORDER.length) % DIRECTION_ORDER.length];
}

/** Does a stroke at `angle` degrees follow the arrow? */
export function matchesDirection(angle: number, direction: SwingDirection): boolean {
  const diff = Math.abs((((angle - DIRECTIONS[direction].angle) % 360) + 540) % 360 - 180);
  return diff <= DIRECTION_TOLERANCE;
}

/** The keyboard / gyro blade can't aim, so a swing always lands on the next real seam, left to right, in the right direction. */
export function autoSlash(scenario: ScenarioFixture, done: number[]): SlashOutcome | null {
  const cut = cutOffsets(scenario).find((offset) => !done.includes(offset));
  return cut === undefined ? null : resolveSlash(scenario, { kind: "seam", boundary: cut }, done);
}
