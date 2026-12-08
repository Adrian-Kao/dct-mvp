import type { ScenarioFixture } from "./scenarioTypes";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid scenario: ${message}`);
}

export function validateScenario(value: unknown): ScenarioFixture {
  assert(typeof value === "object" && value !== null, "root must be an object");
  const data = value as Record<string, unknown>;
  for (const key of ["id", "question"] as const) {
    assert(typeof data[key] === "string" && data[key].length > 0, `${key} is required`);
  }
  assert(typeof data.seed === "number" && Number.isInteger(data.seed), "seed must be an integer");
  assert(data.tokensAreIllustrative === true, "tokens must be marked illustrative");
  assert(data.probabilitiesAreIllustrative === true, "probabilities must be marked illustrative");
  assert(Array.isArray(data.inputTokens) && data.inputTokens.length > 0, "inputTokens are required");
  const tokenIds = new Set<string>();
  data.inputTokens.forEach((token, index) => {
    assert(typeof token === "object" && token !== null, `inputTokens[${index}] must be an object`);
    const item = token as Record<string, unknown>;
    assert(typeof item.id === "string" && item.id.length > 0, `inputTokens[${index}].id is required`);
    assert(!tokenIds.has(item.id), `duplicate token id ${item.id}`);
    tokenIds.add(item.id);
    assert(typeof item.text === "string" && item.text.length > 0, `inputTokens[${index}].text is required`);
    assert(typeof item.tokenId === "number" && Number.isInteger(item.tokenId), `inputTokens[${index}].tokenId must be an integer`);
  });
  const rebuilt = (data.inputTokens as Array<{ text: string }>).map((item) => item.text).join("");
  assert(rebuilt === data.question, "inputTokens must reconstruct question exactly");

  const isVec3 = (value: unknown) => Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === "number" && Number.isFinite(n));
  assert(typeof data.vectorSpace === "object" && data.vectorSpace !== null, "vectorSpace is required");
  const space = data.vectorSpace as Record<string, unknown>;
  assert(Array.isArray(space.lockOrder) && space.lockOrder.length > 0, "vectorSpace.lockOrder is required");
  space.lockOrder.forEach((id) => assert(tokenIds.has(id as string), `unknown lock token ${String(id)}`));
  assert(typeof space.minLocks === "number" && typeof space.maxLocks === "number" && space.minLocks >= 1 && space.minLocks <= space.maxLocks && space.maxLocks <= space.lockOrder.length, "vectorSpace lock limits are invalid");
  assert(typeof space.neighborCount === "number" && space.neighborCount >= 1, "vectorSpace.neighborCount is required");
  assert(typeof space.tokenPositions === "object" && space.tokenPositions !== null, "vectorSpace.tokenPositions are required");
  tokenIds.forEach((id) => assert(isVec3((space.tokenPositions as Record<string, unknown>)[id]), `vectorSpace.tokenPositions.${id} needs a 3D position`));
  assert(Array.isArray(space.words) && space.words.length >= 20, "vectorSpace.words needs at least 20 words");
  space.words.forEach((word, index) => {
    const item = word as Record<string, unknown>;
    assert(typeof item.text === "string" && item.text.length > 0 && isVec3(item.position), `vectorSpace.words[${index}] needs text and a 3D position`);
  });

  const tokenCount = data.inputTokens.length;
  {
    assert(typeof data.attention === "object" && data.attention !== null, "attention is required");
    const attention = data.attention as Record<string, unknown>;
    assert(Array.isArray(attention.keywordTokenIds) && attention.keywordTokenIds.length > 0 && attention.keywordTokenIds.length <= 4, "attention.keywordTokenIds needs 1 to 4 stars");
    assert(new Set(attention.keywordTokenIds).size === attention.keywordTokenIds.length, "attention.keywordTokenIds must not repeat");
    attention.keywordTokenIds.forEach((id) => assert(tokenIds.has(id as string), `unknown attention keyword ${String(id)}`));
    assert(typeof attention.weights === "object" && attention.weights !== null, "attention.weights are required");
    const rows = attention.weights as Record<string, unknown>;
    tokenIds.forEach((id) => {
      const row = rows[id];
      assert(Array.isArray(row) && row.length === tokenCount, `attention.weights.${id} must have ${tokenCount} values`);
      assert(row.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight > 0), `attention.weights.${id} weight must be positive`);
      const sum = (row as number[]).reduce((total, weight) => total + weight, 0);
      assert(Math.abs(sum - 1) < 1e-6, `attention.weights.${id} must add to 1 (received ${sum})`);
    });
    if (attention.heads !== undefined) {
      assert(Array.isArray(attention.heads) && attention.heads.length >= 1 && attention.heads.length <= 6, "attention.heads needs 1 to 6 heads");
      attention.heads.forEach((head, h) => {
        const item = head as Record<string, unknown>;
        assert(typeof item.name === "string" && item.name.length > 0, `attention.heads[${h}].name is required`);
        assert(typeof item.weights === "object" && item.weights !== null, `attention.heads[${h}].weights are required`);
        tokenIds.forEach((id) => {
          const row = (item.weights as Record<string, unknown>)[id];
          assert(Array.isArray(row) && row.length === tokenCount, `attention.heads[${h}].weights.${id} must have ${tokenCount} values`);
          assert(row.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight > 0), `attention.heads[${h}].weights.${id} weight must be positive`);
          const sum = (row as number[]).reduce((total, weight) => total + weight, 0);
          assert(Math.abs(sum - 1) < 1e-3, `attention.heads[${h}].weights.${id} must add to 1 (received ${sum})`);
        });
      });
    }
  }

  if (data.magnet !== undefined) {
    const magnet = data.magnet as Record<string, unknown>;
    assert(typeof magnet === "object" && magnet !== null && Array.isArray(magnet.stars) && magnet.stars.length >= 1, "magnet.stars needs at least one star");
    magnet.stars.forEach((star, s) => {
      const item = star as Record<string, unknown>;
      assert(tokenIds.has(item.tokenId as string), `magnet.stars[${s}].tokenId is unknown`);
      assert(typeof item.galaxy === "string" && item.galaxy.length > 0, `magnet.stars[${s}].galaxy is required`);
      assert(Array.isArray(item.neighbors) && item.neighbors.length >= 1, `magnet.stars[${s}].neighbors are required`);
      item.neighbors.forEach((neighbor, n) => {
        const entry = neighbor as Record<string, unknown>;
        assert(typeof entry.text === "string" && entry.text.length > 0, `magnet.stars[${s}].neighbors[${n}].text is required`);
        assert(typeof entry.similarity === "number" && entry.similarity >= -1 && entry.similarity <= 1, `magnet.stars[${s}].neighbors[${n}].similarity must be -1..1`);
      });
    });
    if (magnet.unrelated !== undefined) assert(Array.isArray(magnet.unrelated) && magnet.unrelated.every((text) => typeof text === "string"), "magnet.unrelated must be a list of words");
  }
  if (data.focus !== undefined) {
    const focus = data.focus as Record<string, unknown>;
    assert(typeof focus === "object" && focus !== null && tokenIds.has(focus.targetTokenId as string), "focus.targetTokenId is unknown");
    for (const key of ["unknown", "blurred", "modelReading"] as const) assert(typeof focus[key] === "string" && (focus[key] as string).length > 0, `focus.${key} is required`);
    assert(Array.isArray(focus.readings), "focus.readings are required");
    focus.readings.forEach((reading, r) => {
      const item = reading as Record<string, unknown>;
      assert(Array.isArray(item.tokenIds) && item.tokenIds.length >= 1 && item.tokenIds.length <= 2 && item.tokenIds.every((id) => tokenIds.has(id as string) && id !== focus.targetTokenId), `focus.readings[${r}].tokenIds needs 1 or 2 other stars`);
      assert(typeof item.text === "string" && item.text.length > 0, `focus.readings[${r}].text is required`);
    });
  }

  if (data.handoff !== undefined) {
    const handoff = data.handoff as Record<string, unknown>;
    assert(typeof handoff === "object" && handoff !== null && Array.isArray(handoff.candidates) && handoff.candidates.length >= 2, "handoff.candidates needs at least 2 candidates");
    handoff.candidates.forEach((candidate, c) => {
      const item = candidate as Record<string, unknown>;
      assert(typeof item.text === "string" && item.text.length > 0 && typeof item.probability === "number" && item.probability > 0 && item.probability < 1, `handoff.candidates[${c}] needs text and a probability`);
    });
  }

  if (data.pulse !== undefined) {
    const pulse = data.pulse as Record<string, unknown>;
    assert(typeof pulse === "object" && pulse !== null && Array.isArray(pulse.ring) && pulse.ring.length >= 4 && pulse.ring.length <= 10, "pulse.ring needs 4 to 10 words");
    const ring = pulse.ring as unknown[];
    assert(ring.every((word) => typeof word === "string" && word.length > 0) && new Set(ring).size === ring.length, "pulse.ring words must be distinct, non-empty strings");
    assert(typeof pulse.lights === "object" && pulse.lights !== null, "pulse.lights is required");
    Object.entries(pulse.lights as Record<string, unknown>).forEach(([id, list]) => {
      assert(tokenIds.has(id), `pulse.lights.${id} is not an input token`);
      assert(Array.isArray(list) && list.length >= 1, `pulse.lights.${id} needs at least one word`);
      list.forEach((light, l) => {
        const item = light as Record<string, unknown>;
        assert(ring.includes(item.word) && typeof item.weight === "number" && item.weight > 0 && item.weight <= 1, `pulse.lights.${id}[${l}] needs a ring word and a weight 0..1`);
      });
    });
  }

  assert(typeof data.answer === "object" && data.answer !== null, "answer is required");
  const answer = data.answer as Record<string, unknown>;
  assert(typeof answer.id === "string" && answer.id.length > 0, "answer.id is required");
  assert(Array.isArray(answer.tokens) && answer.tokens.length > 0, "answer.tokens are required");
  answer.tokens.forEach((token, index) => assert(typeof token === "string" && token.length > 0, `answer.tokens[${index}] must be a non-empty string`));
  if (answer.probabilities !== undefined) {
    assert(Array.isArray(answer.probabilities) && answer.probabilities.length === answer.tokens.length, "answer.probabilities must have one value per answer token");
    answer.probabilities.forEach((value, index) => assert(typeof value === "number" && value > 0 && value <= 1, `answer.probabilities[${index}] must be between 0 and 1`));
  }
  return data as unknown as ScenarioFixture;
}
