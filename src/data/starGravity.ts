import { linksFrom, tokenText } from "./attention";
import type { FocusFixture, FocusReading, ScenarioFixture } from "./scenarioTypes";

/**
 * Station 2 · 星團引力 · 發光圓盤.
 *
 * A round pad. The tokens cut at station 1 drop into its middle one at a time. For each token, segments of the
 * outer ring light up: the ring holds words of the final answer, and a lit segment is a word this token pushes
 * the answer toward, brighter for a bigger push (illustrative: what the token carries after attention has mixed
 * in the rest of the sentence). The visitor hits the lit segments before they fade. The two 人 light different
 * segments: same word, different context. Then every token lights the ring at once, under several heads in
 * parallel, and from the last token the next token comes out as a probability over candidates.
 */
export const IDLE_DEMO_MS = 15_000;
/** How long a round shows its token before the ring lights, and how long the lights stay. */
export const ROUND_INTRO_MS = 700;
export const ROUND_GLOW_MS = 3200;

const PUNCTUATION = /^[\s\p{P}\p{S}]+$/u;
/** Below this much of the energy given out, a reading is still unknown. */
const MIN_SPENT = 0.2;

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

export interface Light { word: string; weight: number }

/** The ring's words, clockwise from the top: hand-written, or the first answer words worth showing. */
export function ringWords(scenario: ScenarioFixture): string[] {
  if (scenario.pulse) return scenario.pulse.ring;
  const words = scenario.answer.tokens.map((token) => token.trim()).filter((token) => token.length >= 2 && !PUNCTUATION.test(token));
  return [...new Set(words)].slice(0, 8);
}

/** The segments one token lights, brightest first. Without hand-written data: two words picked by a hash. */
export function lightsFor(scenario: ScenarioFixture, tokenId: string): Light[] {
  const written = scenario.pulse?.lights[tokenId];
  if (written) return [...written].sort((a, b) => b.weight - a.weight);
  const ring = ringWords(scenario);
  if (ring.length === 0) return [];
  const text = tokenText(scenario, tokenId);
  const first = Math.floor(hash01(`${scenario.id}:${text}:a`) * ring.length);
  const second = (first + 1 + Math.floor(hash01(`${scenario.id}:${text}:b`) * (ring.length - 1))) % ring.length;
  return [{ word: ring[first], weight: 0.8 }, ...(second !== first ? [{ word: ring[second], weight: 0.5 }] : [])];
}

/** A round per input token, in sentence order. */
export function roundTokens(scenario: ScenarioFixture): string[] {
  return scenario.inputTokens.map((token) => token.id);
}

/** Every token's lights added up: how much the whole sentence pushes each ring word (0..1, the top one is 1). */
export function ringTotals(scenario: ScenarioFixture): Record<string, number> {
  const totals: Record<string, number> = Object.fromEntries(ringWords(scenario).map((word) => [word, 0]));
  for (const id of roundTokens(scenario)) for (const light of lightsFor(scenario, id)) totals[light.word] = (totals[light.word] ?? 0) + light.weight;
  const top = Math.max(...Object.values(totals), 0.0001);
  return Object.fromEntries(Object.entries(totals).map(([word, value]) => [word, value / top]));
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
