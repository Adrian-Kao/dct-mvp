/**
 * Station 4 → station 0: the question a visitor drops in becomes the next visitor's token.
 * The prototype keeps the chain in this computer's browser storage. The exhibition still plays the
 * scenario's prepared question (there is no model here to answer a new one); the chain is shown at
 * the entrance and kept for the real system.
 */
const KEY = "before-the-answer.question-chain";
export const QUESTION_LIMIT = 20;

export interface ChainedQuestion {
  text: string;
  via: "typed" | "card";
  at: string;
}

/** The visitor's own question: not blank, at most 20 characters. */
export function questionProblem(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return "還沒有寫下問題。";
  if (Array.from(trimmed).length > QUESTION_LIMIT) return `問題最多 ${QUESTION_LIMIT} 個字，再縮短一點。`;
  return null;
}

export const QUICK_QUESTIONS = [
  "怎麼知道自己真的喜歡一個人？",
  "長大以後，夢想會消失嗎？",
  "為什麼睡前特別容易想太多？",
  "人可以真正忘記一件事嗎？",
];

export function loadQuestionChain(): ChainedQuestion[] {
  try {
    const saved = window.localStorage.getItem(KEY);
    const list = saved ? (JSON.parse(saved) as unknown) : [];
    return Array.isArray(list) ? list.filter((item): item is ChainedQuestion => typeof item?.text === "string") : [];
  } catch {
    return [];
  }
}

export function pushQuestion(question: ChainedQuestion): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...loadQuestionChain(), question].slice(-50)));
  } catch {
    // Storage blocked: the hand-off still shows on screen.
  }
}

/** The newest question in the chain: the token waiting for the next visitor at the entrance. */
export function latestQuestion(): ChainedQuestion | null {
  const chain = loadQuestionChain();
  return chain[chain.length - 1] ?? null;
}
