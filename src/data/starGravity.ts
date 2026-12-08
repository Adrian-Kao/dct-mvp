import { linksFrom, tokenText } from "./attention";
import type { FocusFixture, FocusReading, ScenarioFixture } from "./scenarioTypes";

/**
 * Station 2 · 星團引力 · 字和同義詞的拼圖.
 *
 * The cut tokens fall into the middle of the screen and explode: each token flies to the left as a puzzle piece
 * with a tab (凸), and its synonym, a nearby word in the (illustrative) embedding space, lands on the right with
 * the matching notch (凹). Colour comes from the vector: close vectors, close colours. The visitor drags a token
 * onto its synonym; the fit is their similarity. That is the vector part: meaning is position, and close
 * meanings sit close. Then the attention part: in the sentence every token looks at every other token at once,
 * under several heads, and the second 人 reads as 被想念的人; from the last token the next token comes out as a
 * probability over candidates.
 */
export const IDLE_DEMO_MS = 15_000;
/** A pair at least this similar snaps together. */
export const SNAP_SIMILARITY = 0.75;
/** How many tab shapes there are (pairs beyond this reuse them). */
export const SHAPE_COUNT = 5;

const PUNCTUATION = /^[\s\p{P}\p{S}]+$/u;
/** Below this much of the energy given out, a reading is still unknown. */
const MIN_SPENT = 0.2;

/** Synonyms for common words, used when a question has no hand-written neighbours (magnet.stars). */
const COMMON_SYNONYMS: Record<string, string> = {
  為什麼: "為何", 人: "人類", 會: "能夠", 想念: "思念", 一個: "某個", 我: "自己", 你: "您", 喜歡: "喜愛", 怎麼: "如何",
  可以: "能夠", 什麼: "何物", 時候: "時刻", 朋友: "友人", 快樂: "開心", 難過: "傷心", 害怕: "恐懼", 知道: "曉得",
  覺得: "認為", 想: "思考", 愛: "喜愛", 家: "家庭", 世界: "天下", 未來: "將來", 工作: "職業", 時間: "光陰",
};

/** Deterministic 0..1 from a string. */
export function hash01(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return ((value >>> 0) % 10_000) / 10_000;
}

/** A token's colour from its (illustrative) embedding direction: nearby vectors get nearby hues. */
export function tokenHue(scenario: ScenarioFixture, id: string): number {
  const [x, y, z] = scenario.vectorSpace.tokenPositions[id] ?? [0, 0, 0];
  return Math.round(((Math.atan2(z + y * 0.5, x) * 180) / Math.PI + 360 + 200) % 360);
}

export interface SynonymPair {
  /** The token on the left (each text once: the two 人 share one piece). */
  tokenId: string;
  text: string;
  /** Its synonym on the right: the closest word in the (illustrative) embedding space. */
  synonym: string;
  /** Cosine similarity of the token and its synonym, -1..1. */
  similarity: number;
  /** Which tab/notch shape the pair shares, 0..SHAPE_COUNT-1. */
  shape: number;
}

/** The pairs to play: each content token (each text once) with its closest neighbour. */
export function synonymPairs(scenario: ScenarioFixture): SynonymPair[] {
  const seen = new Set<string>();
  const pairs: SynonymPair[] = [];
  for (const token of scenario.inputTokens) {
    const text = token.text.trim();
    if (!text || PUNCTUATION.test(text) || seen.has(text)) continue;
    seen.add(text);
    const star = scenario.magnet?.stars.find((item) => tokenText(scenario, item.tokenId) === text);
    const top = star?.neighbors.reduce((best, item) => (item.similarity > best.similarity ? item : best));
    const synonym = top?.text ?? COMMON_SYNONYMS[text];
    if (!synonym || synonym === text) continue;
    pairs.push({ tokenId: token.id, text, synonym, similarity: top?.similarity ?? 0.85, shape: pairs.length % SHAPE_COUNT });
  }
  return pairs;
}

function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
  const size = Math.hypot(...a) * Math.hypot(...b);
  return size > 0 ? dot / size : 0;
}

/**
 * How similar a token is to the synonym of another token. Its own synonym: the prepared similarity. Another
 * one: the hand-written neighbour similarity if that word is listed, otherwise a low guess from the tokens'
 * positions; always below the snap line.
 */
export function pairSimilarity(scenario: ScenarioFixture, tokenId: string, synonymOf: string): number {
  const pairs = synonymPairs(scenario);
  const own = pairs.find((pair) => pair.tokenId === tokenId);
  const other = pairs.find((pair) => pair.tokenId === synonymOf);
  if (!own || !other) return 0;
  if (tokenId === synonymOf) return own.similarity;
  const listed = scenario.magnet?.stars.find((star) => tokenText(scenario, star.tokenId) === own.text)?.neighbors.find((item) => item.text === other.synonym);
  if (listed) return Math.min(listed.similarity, SNAP_SIMILARITY - 0.05);
  const positions = scenario.vectorSpace.tokenPositions;
  const guess = 0.15 + Math.max(0, cosine(positions[tokenId] ?? [0, 0, 0], positions[synonymOf] ?? [0, 0, 0])) * 0.4;
  return Math.round(Math.min(guess, SNAP_SIMILARITY - 0.1) * 100) / 100;
}

/** The right column: the synonyms shuffled (the same way every time), none level with its own token. */
export function synonymOrder(scenario: ScenarioFixture): string[] {
  const ids = synonymPairs(scenario).map((pair) => pair.tokenId);
  if (ids.length < 2) return ids;
  const shuffled = [...ids].sort((a, b) => hash01(`${scenario.id}:${a}`) - hash01(`${scenario.id}:${b}`));
  // A cyclic shift if any synonym still sits on its own token's row.
  for (let shift = 0; shift < ids.length; shift += 1) {
    const order = shuffled.map((_, index) => shuffled[(index + shift) % ids.length]);
    if (order.every((id, index) => ids[index] !== id)) return order;
  }
  return shuffled;
}

/** The key a query fits best. */
export function bestKey(scenario: ScenarioFixture, queryId: string): string {
  return linksFrom(scenario, queryId, 0).reduce((best, link) => (link.weight > best.weight ? link : best)).tokenId;
}

/** Queries worth playing: content tokens, each text once (the two 人 share an embedding but not a context). */
export function playableQueries(scenario: ScenarioFixture): string[] {
  return scenario.inputTokens.filter((token) => !PUNCTUATION.test(token.text)).map((token) => token.id);
}

export interface FocusSetup {
  targetId: string;
  /** The other stars of the question, in order: the ones energy can go to. */
  others: string[];
  /** The model's weights from the target to every other star (its look at itself left out), adding to 1. */
  model: Record<string, number>;
  readings: FocusReading[];
  unknown: string;
  blurred: string;
  modelReading: string;
  surprise: { tokenId: string; text: string } | null;
}

function defaultTarget(scenario: ScenarioFixture): string {
  const content = scenario.inputTokens.filter((token) => !PUNCTUATION.test(token.text));
  return (content[content.length - 1] ?? scenario.inputTokens[0]).id;
}

/** The attention part: which star has the question mark, what the model weights are, and how to read a split. */
export function focusSetup(scenario: ScenarioFixture): FocusSetup {
  const fixture: FocusFixture | undefined = scenario.focus;
  const targetId = fixture?.targetTokenId ?? defaultTarget(scenario);
  const target = tokenText(scenario, targetId);
  const links = linksFrom(scenario, targetId, 0);
  const model = Object.fromEntries(links.map((link) => [link.tokenId, link.weight]));
  const others = links.map((link) => link.tokenId);
  const readings = fixture?.readings ?? others.filter((id) => !PUNCTUATION.test(tokenText(scenario, id))).map((id) => ({ tokenIds: [id], text: `跟「${tokenText(scenario, id)}」有關的${target}` }));
  const empty = { unknown: fixture?.unknown ?? `？？的${target}`, blurred: fixture?.blurred ?? `說不清是哪一種${target}` };
  const setup = { targetId, others, model, readings, ...empty, modelReading: "", surprise: fixture?.surprise ?? null };
  return { ...setup, modelReading: fixture?.modelReading ?? readEnergy(setup, model, 1) };
}

/** Energy given to each other star (0..1 of the total). What is not given out stays in the pool. */
export type Energy = Record<string, number>;

export const spent = (energy: Energy) => Object.values(energy).reduce((sum, value) => sum + value, 0);

/** Shares among the stars that got energy (adding to 1), the pool left out. */
export function shares(energy: Energy): Energy {
  const total = spent(energy) || 1;
  return Object.fromEntries(Object.entries(energy).map(([key, value]) => [key, value / total]));
}

/** What the target means right now, given where the energy went. */
export function readEnergy(setup: Pick<FocusSetup, "readings" | "unknown" | "blurred">, energy: Energy, given = spent(energy)): string {
  if (given < MIN_SPENT) return setup.unknown;
  const share = shares(energy);
  const ranked = Object.entries(share).sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first || first[1] < 0.28) return setup.blurred;
  if (second && second[1] >= first[1] * 0.55) {
    const pair = setup.readings.find((reading) => reading.tokenIds.length === 2 && reading.tokenIds.includes(first[0]) && reading.tokenIds.includes(second[0]));
    if (pair) return pair.text;
  }
  return setup.readings.find((reading) => reading.tokenIds.length === 1 && reading.tokenIds[0] === first[0])?.text ?? setup.blurred;
}

/** Each star's colour on the hue wheel, so the target can blend the colours it pays attention to. */
export function starHue(index: number, count: number): number {
  return Math.round((190 + (index / Math.max(1, count)) * 300) % 360);
}

/** The target's live colour: the energy-weighted mix of the stars' hues (on the colour circle). */
export function blendHue(energy: Energy, hueOf: (id: string) => number): number | null {
  let x = 0;
  let y = 0;
  for (const [id, value] of Object.entries(energy)) {
    const angle = (hueOf(id) / 180) * Math.PI;
    x += Math.cos(angle) * value;
    y += Math.sin(angle) * value;
  }
  if (Math.hypot(x, y) < 0.02) return null;
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

export interface Candidate { text: string; probability: number; picked: boolean }

/**
 * The hand-off: the last token's vector, after every layer, gives a probability for each possible next token.
 * One is drawn: always the answer's first token, so station 3 continues from it.
 */
export function nextCandidates(scenario: ScenarioFixture): Candidate[] {
  const first = scenario.answer.tokens[0];
  const listed = scenario.handoff?.candidates ?? [{ text: first, probability: 0.42 }, { text: "因為", probability: 0.18 }, { text: "其實", probability: 0.12 }, { text: "這", probability: 0.08 }, { text: "我", probability: 0.06 }];
  const withFirst = listed.some((candidate) => candidate.text === first) ? listed : [{ text: first, probability: 0.3 }, ...listed];
  return withFirst
    .filter((candidate, index, list) => list.findIndex((other) => other.text === candidate.text) === index)
    .sort((a, b) => b.probability - a.probability)
    .map((candidate) => ({ ...candidate, picked: candidate.text === first }));
}

/** Where each star's attention goes under every head at once (its strongest pull per head), for the all-stars pass. */
export function parallelPulls(scenario: ScenarioFixture, heads: number): Array<{ from: string; to: string; head: number; weight: number }> {
  return scenario.inputTokens.flatMap((token) => Array.from({ length: heads }, (_, head) => {
    const best = linksFrom(scenario, token.id, head).reduce((top, link) => (link.weight > top.weight ? link : top));
    return { from: token.id, to: best.tokenId, head, weight: best.weight };
  }));
}
