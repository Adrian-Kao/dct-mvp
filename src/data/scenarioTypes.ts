export interface InputToken {
  id: string;
  text: string;
  /** Illustrative vocabulary number shown when a cut piece flips over. Same text, same number. */
  tokenId: number;
}

export type Vec3 = [number, number, number];

export interface VectorWord {
  text: string;
  position: Vec3;
}

export interface VectorSpaceFixture {
  /** Question tokens that get faint reference stars (記憶、距離、愛……) placed around them. */
  lockOrder: string[];
  /** Legacy (from the old lock-the-star game); kept so older JSON files still load. */
  minLocks: number;
  maxLocks: number;
  /** How many nearest reference words are named for each of those tokens. */
  neighborCount: number;
  /** Where each question token lands in the star field. Repeated text shares a position. */
  tokenPositions: Record<string, Vec3>;
  /** Background star field of faint words. */
  words: VectorWord[];
}

export interface AttentionHead {
  /** Interpretive name of this head's "law of the universe", e.g. 結構 / 情緒. Illustrative only. */
  name: string;
  /** Same shape as AttentionFixture.weights. */
  weights: Record<string, number[]>;
}

export interface AttentionFixture {
  /** Station 2: stars that glow as a good first grab. */
  keywordTokenIds: string[];
  /**
   * Illustrative attention rows: weights[queryTokenId][i] is how much the
   * query token attends to inputTokens[i]. Each row adds up to 1.
   */
  weights: Record<string, number[]>;
  /**
   * Station 2's attention-head knob. Each head is one "law"; when missing, the knob turns through
   * `weights` plus two heads derived from it (see attentionHeads()).
   */
  heads?: AttentionHead[];
  /** Legacy: plain-language notes from the old guessing game. No longer shown. */
  notes?: Record<string, string>;
}

/** One word floating around a magnet star, and how similar its (illustrative) embedding is. */
export interface MagnetNeighbor {
  text: string;
  /** Cosine-style similarity, -1..1. Above about 0.45 the word is pulled in; below 0.2 it is pushed away. */
  similarity: number;
  /** A surprising or biased neighbour: the sentence shown when it is pulled in. */
  note?: string;
}

export interface MagnetStar {
  tokenId: string;
  /** Name of this token's galaxy in the zoomed-out view, e.g. 思念星系. */
  galaxy: string;
  neighbors: MagnetNeighbor[];
}

/** Station 2, part 1 · 磁星 (Vectorize). Optional: derived from vectorSpace when missing. */
export interface MagnetFixture {
  /** The tokens the visitor holds as a magnet, in knob order. */
  stars: MagnetStar[];
  /** Words that float around but belong to no star (they get pushed away). */
  unrelated?: string[];
}

export interface FocusReading {
  /** The star (or pair of stars) that, holding most of the energy, gives this reading. */
  tokenIds: string[];
  /** The target as it reads then, e.g. 被想念的人. */
  text: string;
}

/** Station 2, part 2 · Attention. Optional: derived from attention.weights when missing. */
export interface FocusFixture {
  /** The star with the question mark, whose meaning the energy decides. */
  targetTokenId: string;
  readings: FocusReading[];
  /** Shown while most energy is still unspent, e.g. ？？的人. */
  unknown: string;
  /** Shown when energy is spread too thin to say, e.g. 說不清是誰的人. */
  blurred: string;
  /** What the model's own weights read as. */
  modelReading: string;
  /** A star the model pays more attention to than people expect (attention sink), shown in the comparison. */
  surprise?: { tokenId: string; text: string };
}

/** Station 2's hand-off: from the last token's vector, the next token is a probability over candidates. */
export interface HandoffFixture {
  /** Illustrative candidates for the first answer token, biggest first. answer.tokens[0] is the one drawn. */
  candidates: Array<{ text: string; probability: number }>;
}

/**
 * Station 2's glowing pad: the outer ring holds words of the final answer; for each token shown in the middle,
 * the segments it pushes toward light up (illustrative: how much that token, after attention, contributes to
 * each answer word). The same word in two places (the two 人) can light different segments.
 */
export interface PulseFixture {
  /** The ring's words, clockwise from the top: 4 to 10 words that appear in answer.tokens. */
  ring: string[];
  /** For each input token id: the ring words it lights, with a weight 0..1 (brightness). */
  lights: Record<string, Array<{ word: string; weight: number }>>;
}

export interface AnswerFixture {
  id: string;
  /** Illustrative answer tokens, released one per pump. Joined they form the full answer. */
  tokens: string[];
  /** Optional, illustrative: the chance of each token when it was picked (0–1). Derived when missing. */
  probabilities?: number[];
}

export interface ScenarioFixture {
  id: string;
  question: string;
  seed: number;
  tokensAreIllustrative: boolean;
  probabilitiesAreIllustrative: boolean;
  inputTokens: InputToken[];
  vectorSpace: VectorSpaceFixture;
  /** Station 2 gravity beams: illustrative attention weights, one table per head. */
  attention: AttentionFixture;
  magnet?: MagnetFixture;
  focus?: FocusFixture;
  handoff?: HandoffFixture;
  pulse?: PulseFixture;
  answer: AnswerFixture;
}

