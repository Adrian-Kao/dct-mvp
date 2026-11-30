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
  answer: AnswerFixture;
}

