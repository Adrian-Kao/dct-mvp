import { useCallback, useEffect, useMemo, useRef, useState, type AnimationEvent as ReactAnimationEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { autoSlash, cutDirection, cutOffsets, DIRECTIONS, freedTokenIndexes, resolveSlash, sentenceChars, type SlashHit, type SlashOutcome } from "../data/tokenCuts";
import { playClank, playCrack, playSwish, playThud } from "../input/sliceSounds";
import { AvatarCanvas } from "../visual/AvatarCanvas";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

interface TrailPoint { x: number; y: number; t: number }
interface Stroke { last: { x: number; y: number }; recent: Array<{ x: number; y: number }>; length: number; hits: number; lastHit: number }
/** Where (in arena pixels) and at what angle (degrees) the blade landed. */
interface Impact { x: number; y: number; angle: number }
/** Short-lived slash effects drawn over the arena. */
type Fx =
  | { id: number; kind: "burst" | "spark"; x: number; y: number; angle: number; seeds: number[] }
  | { id: number; kind: "text"; x: number; y: number; text: string; tone: "hit" | "miss" | "combo" }
  | { id: number; kind: "fly"; x: number; y: number; text: string; side: number };

type FxInput = Fx extends unknown ? (Fx extends infer T ? (T extends Fx ? Omit<T, "id"> : never) : never) : never;

const TRAIL_MS = 260;
const FX_MS = 1100;
const COMBO_MS = 900;
const MIN_HIT_GAP_MS = 140;
/** One throw: the sentence glides down from one side of the screen and lands after LIVE_MS; it can be cut all the way down. */
const LIVE_MS = 8500;
/** Where each throw comes from (vw, vh away from its usual spot) and where it lands; the side changes every throw. */
const THROW_PATHS = [
  { from: [-55, -45], to: [14, 20] },
  { from: [52, -42], to: [-14, 20] },
  { from: [-8, -60], to: [6, 22] },
  { from: [-62, -8], to: [16, 18] },
  { from: [60, -12], to: [-16, 18] },
  { from: [30, -58], to: [-10, 22] },
];
const BEAT_MS = 1000;
const RETHROW_MS = 750;

/**
 * Any other input (a Kinect hand tracker, say) can swing the same blade by dispatching
 * `window.dispatchEvent(new CustomEvent(BLADE_EVENT, { detail: { phase, x, y } }))` with screen (client) pixels.
 */
export const BLADE_EVENT = "before-the-answer:blade";
export interface BladeDetail { phase: "start" | "move" | "end"; x: number; y: number }

export function TokenizationScene() {
  const { state, dispatch, scenario } = useExperience();
  const ready = state.scenePhase === "ready" && state.scene === "tokenization";
  const reduced = state.settings.reducedMotion;
  const chars = useMemo(() => sentenceChars(scenario), [scenario]);
  const cuts = useMemo(() => cutOffsets(scenario), [scenario]);
  const [done, setDone] = useState<number[]>([]);
  const [freshCut, setFreshCut] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [slashes, setSlashes] = useState(0);
  const [bounce, setBounce] = useState<{ tokenIndex: number | null; key: number } | null>(null);
  const arenaRef = useRef<HTMLDivElement>(null);
  const sentenceRef = useRef<HTMLParagraphElement>(null);
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const strokeRef = useRef<Stroke | null>(null);
  const [fx, setFx] = useState<Fx[]>([]);
  const [shake, setShake] = useState(false);
  const fxIdRef = useRef(0);
  const comboRef = useRef({ count: 0, at: 0 });
  const doneRef = useRef(done);
  const [throwKey, setThrowKey] = useState(0);
  const [dropped, setDropped] = useState(false);
  const [misses, setMisses] = useState(0);
  const complete = done.length === cuts.length;
  const freed = useMemo(() => new Set(freedTokenIndexes(scenario, done)), [done, scenario]);

  const addFx = useCallback((items: FxInput[]) => {
    if (reduced) return;
    const made = items.map((item) => ({ ...item, id: (fxIdRef.current += 1) }) as Fx);
    setFx((list) => [...list, ...made]);
    window.setTimeout(() => setFx((list) => list.filter((item) => !made.includes(item))), FX_MS);
  }, [reduced]);

  /** Arena pixels of a client point. */
  const toArena = useCallback((x: number, y: number) => {
    const rect = arenaRef.current?.getBoundingClientRect();
    return rect ? { x: x - rect.left, y: y - rect.top } : { x, y };
  }, []);

  /** The middle of the seam before character `offset`, or the middle of the sentence. */
  const seamImpact = useCallback((offset: number | null): Impact => {
    const left = offset ? charRefs.current[offset - 1]?.getBoundingClientRect() : null;
    const right = offset ? charRefs.current[offset]?.getBoundingClientRect() : null;
    const box = sentenceRef.current?.getBoundingClientRect();
    const x = left && right ? (left.right + right.left) / 2 : box ? box.left + box.width / 2 : 0;
    const y = left ? left.top + left.height / 2 : box ? box.top + box.height / 2 : 0;
    return { ...toArena(x, y), angle: 70 + Math.random() * 40 };
  }, [toArena]);

  /** One blade stroke landed; only a real tokenizer seam splits, anything else bounces off. */
  const slash = useCallback((outcome: SlashOutcome | null, at?: Impact) => {
    if (!ready || !outcome) return;
    playSwish();
    setSlashes((count) => count + 1);
    setMessage(outcome.message);
    const seeds = () => Array.from({ length: 16 }, () => Math.random());
    if (outcome.result === "bounce") {
      playClank();
      setBounce((previous) => ({ tokenIndex: outcome.tokenIndex, key: (previous?.key ?? 0) + 1 }));
      const impact = at ?? seamImpact(null);
      comboRef.current = { count: 0, at: 0 };
      addFx([
        { kind: "spark", x: impact.x, y: impact.y, angle: impact.angle, seeds: seeds() },
        { kind: "text", x: impact.x, y: impact.y - 40, text: outcome.message.startsWith("方向不對") ? "反了！鏘！" : "鏘！", tone: "miss" },
      ]);
      return;
    }
    playCrack();
    setBounce(null);
    const impact = at ?? seamImpact(outcome.cut);
    const now = performance.now();
    const combo = now - comboRef.current.at < COMBO_MS ? comboRef.current.count + 1 : 1;
    comboRef.current = { count: combo, at: now };
    // Tokens this cut sets free fly up out of the sentence, spinning, before they drop into the tray.
    const before = new Set(freedTokenIndexes(scenario, doneRef.current));
    const after = freedTokenIndexes(scenario, [...doneRef.current, outcome.cut]).filter((index) => !before.has(index));
    const flies = after.flatMap((index) => {
      const start = index === 0 ? 0 : cuts[index - 1];
      const end = index === cuts.length ? chars.length : cuts[index];
      const rects = charRefs.current.slice(start, end).map((span) => span?.getBoundingClientRect()).filter((rect): rect is DOMRect => Boolean(rect));
      if (!rects.length) return [];
      const center = toArena((rects[0].left + rects[rects.length - 1].right) / 2, rects[0].top + rects[0].height / 2);
      return [{ kind: "fly" as const, ...center, text: scenario.inputTokens[index].text, side: center.x < impact.x ? -1 : 1 }];
    });
    addFx([
      { kind: "burst", x: impact.x, y: impact.y, angle: impact.angle, seeds: seeds() },
      { kind: "text", x: impact.x, y: impact.y - 56, text: combo > 1 ? `連切 ×${combo}！` : "切中！", tone: combo > 1 ? "combo" : "hit" },
      ...flies,
    ]);
    setShake(true);
    window.setTimeout(() => setShake(false), 320);
    setDone((previous) => (previous.includes(outcome.cut) ? previous : [...previous, outcome.cut]));
    setFreshCut(outcome.cut);
  }, [addFx, chars.length, cuts, ready, scenario, seamImpact, toArena]);

  const slashRef = useRef(slash);
  useEffect(() => { slashRef.current = slash; doneRef.current = done; });

  const live = ready && !complete && !reduced && !dropped;
  // A low beat keeps time while the sentence falls.
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => playThud(), BEAT_MS);
    return () => window.clearInterval(timer);
  }, [live, throwKey]);

  /** Time ran out before it was all cut: the uncut pieces shatter and fly in again from new sides. */
  const landed = (event: ReactAnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.animationName !== "throw-live" || complete) return;
    playThud(true);
    const box = sentenceRef.current?.getBoundingClientRect();
    if (box) {
      const center = toArena(box.left + box.width / 2, box.top + box.height / 2);
      const seeds = () => Array.from({ length: 22 }, () => Math.random());
      addFx([
        { kind: "spark", x: center.x - box.width / 4, y: center.y, angle: 0, seeds: seeds() },
        { kind: "spark", x: center.x + box.width / 4, y: center.y, angle: 0, seeds: seeds() },
        { kind: "text", x: center.x, y: center.y - 50, text: "落地碎了！再來一次", tone: "miss" },
      ]);
    }
    setMisses((count) => count + 1);
    setMessage("沒切完就落地，碎了。已經切開的會留著，句子會從另一個方向再降落一次。");
    setDropped(true);
    window.setTimeout(() => {
      setDropped(false);
      setThrowKey((key) => key + 1);
    }, RETHROW_MS);
  };

  // Keyboard stands in for the hand-held gyro blade: it can't aim, so each swing takes the next real seam.
  useEffect(() => {
    if (!ready) return;
    const handleKey = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, button, .presenter-panel")) return;
      if (event.key !== " " && event.key !== "ArrowDown") return;
      event.preventDefault();
      if (event.repeat) return;
      slashRef.current(autoSlash(scenario, doneRef.current));
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [ready, scenario]);

  // The blade trail fades out on its own.
  useEffect(() => {
    if (!trail.length) return;
    const frame = requestAnimationFrame(() => {
      const now = performance.now();
      setTrail((points) => points.filter((point) => now - point.t < TRAIL_MS));
    });
    return () => cancelAnimationFrame(frame);
  }, [trail]);

  const toLocal = (cx: number, cy: number) => ({ ...toArena(cx, cy), cx, cy });

  /**
   * What the blade crossed at screen x: a seam between two characters (only a narrow band around the
   * gap counts), or the body of a character.
   */
  const hitAt = (clientX: number): SlashHit => {
    const rects = charRefs.current.map((span) => span?.getBoundingClientRect() ?? null);
    for (let boundary = 1; boundary < rects.length; boundary += 1) {
      const left = rects[boundary - 1];
      const right = rects[boundary];
      if (!left || !right) continue;
      const seamX = (left.right + right.left) / 2;
      const tolerance = Math.max((right.left - left.right) / 2, Math.min(left.width, right.width) * 0.2);
      if (Math.abs(clientX - seamX) <= tolerance) return { kind: "seam", boundary };
    }
    const index = rects.findIndex((rect) => rect && clientX >= rect.left && clientX <= rect.right);
    return index >= 0 ? { kind: "char", index } : { kind: "outside" };
  };

  const bladeStart = (cx: number, cy: number) => {
    if (!ready || complete) return;
    const point = toLocal(cx, cy);
    strokeRef.current = { last: { x: cx, y: cy }, recent: [{ x: cx, y: cy }], length: 0, hits: 0, lastHit: 0 };
    setTrail([{ x: point.x, y: point.y, t: performance.now() }]);
  };

  const bladeMove = (cx: number, cy: number) => {
    const stroke = strokeRef.current;
    if (!stroke) return;
    const point = toLocal(cx, cy);
    const now = performance.now();
    setTrail((points) => [...points.filter((item) => now - item.t < TRAIL_MS), { x: point.x, y: point.y, t: now }]);
    const from = stroke.last;
    const to = { x: cx, y: cy };
    stroke.length += Math.hypot(to.x - from.x, to.y - from.y);
    stroke.last = to;
    stroke.recent = [...stroke.recent.slice(-5), to];
    const box = sentenceRef.current?.getBoundingClientRect();
    if (!box || from.y === to.y) return;
    // Did this bit of the stroke cross the sentence's middle line, inside the sentence?
    const midY = box.top + box.height / 2;
    if ((from.y - midY) * (to.y - midY) > 0) return;
    const crossX = from.x + ((midY - from.y) / (to.y - from.y)) * (to.x - from.x);
    if (crossX < box.left || crossX > box.right) return;
    if (now - stroke.lastHit < MIN_HIT_GAP_MS) return;
    stroke.hits += 1;
    stroke.lastHit = now;
    // The swing direction comes from the last few points, not one jittery step.
    const origin = stroke.recent[0];
    const angle = (Math.atan2(to.y - origin.y, to.x - origin.x) * 180) / Math.PI;
    slashRef.current(resolveSlash(scenario, hitAt(crossX), doneRef.current, angle, cutDirection(throwKey)), { ...toArena(crossX, midY), angle });
  };

  const bladeEnd = () => {
    const stroke = strokeRef.current;
    strokeRef.current = null;
    if (stroke && stroke.hits === 0 && stroke.length > 60 && !complete) {
      playSwish();
      setMessage("劈空了！照畫面中間的箭頭方向，讓刀劃過句子。");
    }
  };

  const bladeRef = useRef({ bladeStart, bladeMove, bladeEnd });
  useEffect(() => { bladeRef.current = { bladeStart, bladeMove, bladeEnd }; });
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<BladeDetail>).detail;
      if (!detail) return;
      if (detail.phase === "start") bladeRef.current.bladeStart(detail.x, detail.y);
      else if (detail.phase === "move") bladeRef.current.bladeMove(detail.x, detail.y);
      else bladeRef.current.bladeEnd();
    };
    window.addEventListener(BLADE_EVENT, handle);
    return () => window.removeEventListener(BLADE_EVENT, handle);
  }, []);

  const startStroke = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    bladeStart(event.clientX, event.clientY);
  };
  const moveStroke = (event: ReactPointerEvent<HTMLDivElement>) => bladeMove(event.clientX, event.clientY);
  const endStroke = () => bladeEnd();

  // Group the characters into the chunks the cuts have made so far.
  const chunks: Array<{ start: number; end: number; tokenIndex: number | null }> = [];
  const sortedCuts = [...done].sort((a, b) => a - b);
  [0, ...sortedCuts].forEach((start, index) => {
    const end = sortedCuts[index] ?? chars.length;
    const tokenIndex = start === 0 ? 0 : cuts.indexOf(start) + 1;
    const isSingle = (tokenIndex === cuts.length ? chars.length : cuts[tokenIndex]) === end;
    chunks.push({ start, end, tokenIndex: isSingle && freed.has(tokenIndex) ? tokenIndex : null });
  });

  const path = THROW_PATHS[throwKey % THROW_PATHS.length];
  /** One swing direction per fall: it only changes once the sentence lands and is thrown again. */
  const want = cutDirection(throwKey);

  const tokenStart = (index: number) => (index === 0 ? 0 : cuts[index - 1]);
  const bounceHits = (chunk: { start: number; end: number }) => {
    if (!bounce || bounce.tokenIndex === null) return false;
    const start = tokenStart(bounce.tokenIndex);
    return start >= chunk.start && start < chunk.end;
  };

  useVoiceLine(complete, [SYSTEM_LINES.tokenizationDone(scenario.inputTokens.length)]);
  const hint = complete
    ? `系統：${scenario.inputTokens.length} 個 token。對模型來說，這句話現在是 ${scenario.inputTokens.length} 個數字。`
    : message ?? `句子降落中！這一輪每一刀都${DIRECTIONS[want].label}揮，沿著虛線切（或按 Space 揮一刀）。落地後才換方向。`;

  return (
    <div className={`scene-shell tokenization-shell${complete ? " is-complete" : ""}`} data-slice-cuts={done.length} data-slice-complete={complete} data-slice-misses={misses}>
      <SceneHeading eyebrow="站 1 · TOKENIZATION 切字" title="把問題切開：AI 一塊一塊讀。" />
      <MissionCard
        station="站 1 · 切字"
        task="模型讀不懂一整句話。把它切開：問題從不同方向降落，在它落地之前，沿著虛線揮刀把句子劈開。"
        steps={[
          { text: "追著降落的字，沿著虛線、照中間箭頭的方向揮刀", keys: ["拖曳", "Space"], done: slashes > 0 },
          { text: "只有劈在 tokenizer 的切縫上、方向也對，才會裂開；其他地方會彈刀", done: done.length > 0 },
          { text: `把句子全部切開（${done.length} / ${cuts.length} 刀）`, done: complete },
          { text: "切下的字片掉到下方，翻面變成數字編號", done: complete },
        ]}
        learned="AI 不是把一句話當成整體理解，而是先切成片段、轉成編號。切在哪裡由 tokenizer 決定；同一個字（人）永遠是同一個編號。"
        showLearned={complete}
      />

      <div
        ref={arenaRef}
        className={`slice-arena${shake && !reduced ? " is-shaking" : ""}`}
        data-entry-target="true"
        data-entry-order="1"
        onPointerDown={startStroke}
        onPointerMove={moveStroke}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
      >
        {!complete && (
          <div className="slice-guide" data-dir={want} aria-hidden="true" style={{ ["--guide-angle" as string]: `${DIRECTIONS[want].angle}deg` }}>
            <span key={`streak-${throwKey}`} className="guide-streak" />
            <b key={`arrow-${throwKey}`} className="guide-arrow">{DIRECTIONS[want].arrow}</b>
            <small>這一輪：都{DIRECTIONS[want].label}揮</small>
            {live && <i key={`timer-${throwKey}`} className="guide-timer" style={{ ["--live-ms" as string]: `${LIVE_MS}ms` }} />}
          </div>
        )}
        <div
          key={throwKey}
          className={`slice-throw${reduced ? " is-still" : ""}${live ? " is-live" : ""}${dropped ? " is-dropped" : ""}`}
          data-throw-from={path.from.join(",")}
          style={{
            ["--live-ms" as string]: `${LIVE_MS}ms`,
            ["--from-x" as string]: `${path.from[0]}vw`,
            ["--from-y" as string]: `${path.from[1]}vh`,
            ["--to-x" as string]: `${path.to[0]}vw`,
            ["--to-y" as string]: `${path.to[1]}vh`,
          }}
          onAnimationEnd={landed}
        >
          <p ref={sentenceRef} className="slice-sentence token-question" aria-label={scenario.question} aria-hidden={complete}>
            {chunks.map((chunk, index) => (
              <span
                key={`${chunk.start}-${chunk.end}-${bounceHits(chunk) ? bounce?.key : 0}`}
                className={`slice-chunk${chunk.tokenIndex !== null ? " is-freed" : ""}${chunk.start === freshCut || chunk.end === freshCut ? " is-fresh" : ""}${bounceHits(chunk) ? " is-bounce" : ""}`}
                style={{ ["--tilt" as string]: `${index === 0 ? 0 : (index % 2 ? 1 : -1) * Math.min(6, 2 + index)}deg`, ["--i" as string]: index }}
              >
                {chars.slice(chunk.start, chunk.end).map((char, offset) => (
                  <span key={chunk.start + offset} className="slice-char" ref={(span) => { charRefs.current[chunk.start + offset] = span; }} aria-hidden="true">
                    {char}
                    {/* A dashed cut line on every real seam still whole, slanted the way this swing must go. */}
                    {cuts.includes(chunk.start + offset) && !done.includes(chunk.start + offset) && (
                      <i className="seam-guide" data-cut={chunk.start + offset} data-dir={want} style={{ ["--guide-angle" as string]: `${DIRECTIONS[want].angle}deg` }} />
                    )}
                  </span>
                ))}
              </span>
            ))}
          </p>
        </div>
        <svg className="slice-trail" aria-hidden="true">
          {trail.length > 1 && (
            <>
              <polyline className="trail-glow" points={trail.map((point) => `${point.x},${point.y}`).join(" ")} />
              <polyline className="trail-core" points={trail.map((point) => `${point.x},${point.y}`).join(" ")} />
            </>
          )}
        </svg>
        <div className="slice-fx" aria-hidden="true">
          {fx.map((item) => {
            if (item.kind === "text") return <span key={item.id} className={`fx-text is-${item.tone}`} style={{ left: item.x, top: item.y }}>{item.text}</span>;
            if (item.kind === "fly") return <span key={item.id} className="fx-fly" style={{ left: item.x, top: item.y, ["--side" as string]: item.side }}>{item.text}</span>;
            return (
              <span key={item.id} className={`fx-${item.kind}`} style={{ left: item.x, top: item.y, ["--angle" as string]: `${item.angle}deg` }}>
                <i className="fx-flash" />
                {item.seeds.map((seed, index) => {
                  const theta = (index / item.seeds.length) * Math.PI * 2 + seed;
                  const reach = (item.kind === "burst" ? 70 : 40) + seed * (item.kind === "burst" ? 110 : 50);
                  return <b key={index} style={{ ["--dx" as string]: `${Math.cos(theta) * reach}px`, ["--dy" as string]: `${Math.sin(theta) * reach + 40}px`, ["--size" as string]: `${4 + seed * 7}px` }} />;
                })}
              </span>
            );
          })}
        </div>

        {state.avatar && (
          <div className="slice-avatar" aria-hidden="true">
            <AvatarCanvas points={state.avatar.points} edges={state.avatar.edges} reveal={1} dissolve={0.55} size={72} />
            <span>{state.avatar.modelNumber}</span>
          </div>
        )}

        <div className="token-row token-tray" aria-label={`${scenario.inputTokens.length} 個 token`}>
          {scenario.inputTokens.map((token) => (freed.has(scenario.inputTokens.indexOf(token)) ? (
            <div
              key={token.id}
              className={`token-chip${reduced ? " is-instant" : ""}`}
              aria-label={`「${token.text}」→ 編號 ${token.tokenId}`}
              data-transition-item="true"
              data-transition-id={token.id}
              data-transition-role="retained"
              data-transition-source="dom"
            >
              <div className="chip-inner">
                <span className="chip-front">{token.text}</span>
                <span className="chip-back"><b>#{token.tokenId}</b><small>{token.text}</small></span>
              </div>
            </div>
          ) : <div key={token.id} className="token-slot" aria-hidden="true" />))}
        </div>
      </div>

      <div className="slice-console" data-entry-target="true" data-entry-order="3">
        <p className="interaction-hint" role="status">{hint}</p>
      </div>
      <div className="scene-controls" data-entry-target="true" data-entry-order="4">
        <button type="button" className="primary-button" disabled={!complete || !ready} onClick={() => dispatch({ type: "REQUEST_TRANSITION", target: "vector" })}>
          {complete ? "帶著編號前往站 2" : `還有 ${cuts.length - done.length} 刀`}
        </button>
      </div>
    </div>
  );
}
