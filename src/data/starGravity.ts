import { linksFrom, tokenText } from "./attention";
import type { FocusFixture, FocusReading, MagnetStar, ScenarioFixture } from "./scenarioTypes";

/**
 * Station 2 · 星團引力, in two parts.
 *
 * 1. 磁星 (Vectorize): the visitor holds one token of the question as a magnet. Words float around;
 *    similar ones are pulled in (faster and tighter the more similar), unrelated ones are pushed away.
 *    The knob switches to the next token. After a few tokens, 拉遠 zooms out to every token's galaxy.
 * 2. 注意力 (Attention): the question is a row of stars and one target star has a question mark.
 *    The visitor has a fixed 100% of energy and pours it into the stars (giving more to one leaves less
 *    for the rest). The target's colour and meaning change live. 注入 sends light from every star into the
 *    target by its share (a weighted mix of their information); no star merges or disappears. The flare's
 *    size comes from focus and from how close the split is to the model's (illustrative) weights.
 *    Then every star turns out to do the same at once, with several heads in parallel; and from the last
 *    token, the next token comes out as a probability over candidates, handed to station 3.
 *
 * Every number here is illustrative, prepared per question. No live model runs.
 */
export const MIN_MAGNET_VISITS = 3;
/** Magnets to try before 拉遠 (all of them when the question has fewer). */
export function visitsNeeded(scenario: ScenarioFixture): number {
  return Math.min(MIN_MAGNET_VISITS, magnetStars(scenario).length);
}
/** How long a magnet must be held before its token counts as visited. */
export const VISIT_HOLD_MS = 1200;
export const IDLE_DEMO_MS = 15_000;
/** Similarity at or above which a word is pulled into orbit; below REPEL_BELOW it is pushed away. */
export const PULL_FROM = 0.45;
export const REPEL_BELOW = 0.2;
/** Share of the 100% energy poured per second while a star is held. */
export const POUR_PER_SECOND = 0.45;
/** At least this much of the energy must be given out before 碰撞. */
export const MIN_SPENT = 0.2;

const PUNCTUATION = /^[\s\p{P}\p{S}]+$/u;

/** Deterministic 0..1 from a string, so a word drifts the same way every run. */
export function hash01(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return ((value >>> 0) % 10_000) / 10_000;
}

/** The magnet stars, in knob order. A question without hand-written data gets them from the star map. */
export function magnetStars(scenario: ScenarioFixture): MagnetStar[] {
  if (scenario.magnet?.stars.length) return scenario.magnet.stars;
  const space = scenario.vectorSpace;
  const ids = [...new Set([...space.lockOrder, ...scenario.inputTokens.filter((token) => !PUNCTUATION.test(token.text)).map((token) => token.id)])];
  const seen = new Set<string>();
  return ids
    .filter((id) => {
      const text = tokenText(scenario, id);
      if (seen.has(text)) return false;
      seen.add(text);
      return true;
    })
    .slice(0, 5)
    .map((id) => {
      const origin = space.tokenPositions[id];
      const neighbors = space.words
        .map((word) => ({ text: word.text, distance: Math.hypot(word.position[0] - origin[0], word.position[1] - origin[1], word.position[2] - origin[2]) }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 8)
        .map((word) => ({ text: word.text, similarity: Math.round(Math.max(0.3, Math.min(0.95, 1 - word.distance / 3)) * 100) / 100 }));
      return { tokenId: id, galaxy: `${tokenText(scenario, id)}星系`, neighbors };
    });
}

export interface Particle {
  text: string;
  /** Home position in % of the field, where it drifts when no magnet holds it. */
  homeX: number;
  homeY: number;
  /** Orbit angle (rad) and phase, fixed per word. */
  angle: number;
}

/** Every word that floats in the field: each star's neighbours plus a few unrelated words. */
export function magnetParticles(scenario: ScenarioFixture): Particle[] {
  const stars = magnetStars(scenario);
  const listed = new Set(stars.flatMap((star) => star.neighbors.map((neighbor) => neighbor.text)));
  const unrelated = scenario.magnet?.unrelated ?? scenario.vectorSpace.words.map((word) => word.text).filter((text) => !listed.has(text)).slice(0, 18);
  const texts = [...new Set([...listed, ...unrelated])];
  return texts.map((text, index) => {
    const a = hash01(text);
    const b = hash01(`${text}·y`);
    // Spread over the field, avoiding the very centre where the magnet sits.
    const ring = 0.55 + b * 0.45;
    const theta = (index / texts.length) * Math.PI * 2 + a * 0.9;
    return { text, homeX: 50 + Math.cos(theta) * 44 * ring, homeY: 50 + Math.sin(theta) * 42 * ring, angle: a * Math.PI * 2 };
  });
}

/** How similar a floating word is to the magnet. Words not listed for this star are unrelated. */
export function similarity(star: MagnetStar, text: string): number {
  const found = star.neighbors.find((neighbor) => neighbor.text === text);
  if (found) return found.similarity;
  return Math.round((-0.12 - hash01(`${star.tokenId}:${text}`) * 0.35) * 100) / 100;
}

export type MagnetPull = "pulled" | "drift" | "pushed";
export function pullOf(value: number): MagnetPull {
  return value >= PULL_FROM ? "pulled" : value < REPEL_BELOW ? "pushed" : "drift";
}

/** Orbit radius (in % of the field height) around the magnet: tighter for more similar words. */
export function orbitRadius(value: number): number {
  return 15 + (1 - Math.max(0, Math.min(1, value))) * 46;
}

/** How quickly (per second, 0..1 of the remaining gap) a word moves to its spot: faster when more similar. */
export function pullRate(value: number): number {
  return value >= PULL_FROM ? 0.6 + value * 4.2 : value < REPEL_BELOW ? 2.2 : 0.5;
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

export function emptyEnergy(setup: FocusSetup): Energy {
  return Object.fromEntries(setup.others.map((id) => [id, 0]));
}

export const spent = (energy: Energy) => Object.values(energy).reduce((sum, value) => sum + value, 0);

/**
 * Pour `amount` into one star. It comes from the pool first; once the pool is empty it is taken from the
 * other stars in proportion to what they hold. The total never goes above 100%.
 */
export function pour(energy: Energy, id: string, amount: number): Energy {
  if (!(id in energy) || amount <= 0) return energy;
  const next = { ...energy };
  const room = Math.min(amount, 1 - next[id]);
  if (room <= 0) return energy;
  const pool = Math.max(0, 1 - spent(next));
  const fromPool = Math.min(pool, room);
  let fromOthers = room - fromPool;
  const othersTotal = spent(next) - next[id];
  next[id] += fromPool;
  if (fromOthers > 0 && othersTotal > 0) {
    fromOthers = Math.min(fromOthers, othersTotal);
    for (const key of Object.keys(next)) if (key !== id) next[key] = Math.max(0, next[key] - (next[key] / othersTotal) * fromOthers);
    next[id] += fromOthers;
  }
  return next;
}

/** Pull energy back from every star into the pool, in proportion to what each holds. */
export function pullBack(energy: Energy, amount: number): Energy {
  const total = spent(energy);
  if (total <= 0 || amount <= 0) return energy;
  const keep = Math.max(0, total - amount) / total;
  return Object.fromEntries(Object.entries(energy).map(([key, value]) => [key, value * keep]));
}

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

export interface FocusScore {
  /** How close the split is to the model's weights, 0..1 (1 − half the L1 distance). */
  match: number;
  /** How concentrated the split is, 0..1 (1 − normalised entropy). */
  focus: number;
  /** Supernova size, about 0.5..2. */
  power: number;
}

export function scoreFocus(setup: FocusSetup, energy: Energy): FocusScore {
  const share = shares(energy);
  const distance = setup.others.reduce((sum, id) => sum + Math.abs((share[id] ?? 0) - (setup.model[id] ?? 0)), 0);
  const match = Math.max(0, 1 - distance / 2);
  const entropy = setup.others.reduce((sum, id) => ((share[id] ?? 0) > 0 ? sum - share[id] * Math.log(share[id]) : sum), 0);
  const focus = setup.others.length > 1 ? Math.max(0, 1 - entropy / Math.log(setup.others.length)) : 1;
  const power = 0.5 + match * 1.1 + focus * 0.4;
  return { match: round2(match), focus: round2(focus), power: round2(power) };
}

const round2 = (value: number) => Math.round(value * 100) / 100;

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

/** The model's split as an energy table (presenter jumps, the idle demo, the comparison overlay). */
export function modelEnergy(setup: FocusSetup): Energy {
  return { ...setup.model };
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
