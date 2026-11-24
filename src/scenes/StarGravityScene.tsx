import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, tokenText } from "../data/attention";
import type { ScenarioFixture, Vec3 } from "../data/scenarioTypes";
import { project } from "../data/vectorSpace";
import { bite, chainScore, edibleNext, greedyChain, IDLE_DEMO_MS, ROUND_MS, roundStart, SNAKE_ROUNDS } from "../data/starSnake";
import { playClank, playCrack, playNote } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

/** The cluster holds still so the visitor can chase stars with the hand. */
const VIEW_ANGLE = -0.35;
/** How close (px) the snake's head must come to a star to touch it. */
const TOUCH_PX = 38;
/** A weak star can only bounce the snake once in this long. */
const BOUNCE_COOLDOWN_MS = 900;
/** Head trail points between two body segments, and the spacing (in % of the field) between trail points. */
const SEGMENT_POINTS = 4;
const TRAIL_STEP = 1.1;
const COIL_MS = 1700;
const DEMO_STEP_MS = 900;
const FX_MS = 1000;

/**
 * Any other input (a Kinect hand tracker with fist detection, say) can drive the snake by dispatching
 * `window.dispatchEvent(new CustomEvent(HAND_EVENT, { detail: { phase, x, y } }))` in screen (client) pixels:
 * "grab" = fist closes, "move" = hand moves, "open" = hand opens.
 */
export const HAND_EVENT = "before-the-answer:hand";
export interface HandDetail { phase: "grab" | "move" | "open"; x: number; y: number }

interface Point { x: number; y: number }
type Fx = { id: number; x: number; y: number; text: string; tone: "eat" | "bounce" | "coil" };

function toScreen(position: Vec3) {
  const point = project(position, VIEW_ANGLE);
  return { x: 50 + point.x * 42, y: 50 + point.y * 38, depth: point.depth };
}

/** Every token becomes a star. Repeated text (人) shares an embedding, so the copy sits just beside it. */
function starPositions(scenario: ScenarioFixture): Record<string, Vec3> {
  const seen = new Map<string, number>();
  const result: Record<string, Vec3> = {};
  for (const token of scenario.inputTokens) {
    const base = scenario.vectorSpace.tokenPositions[token.id];
    const copy = seen.get(token.text) ?? 0;
    seen.set(token.text, copy + 1);
    result[token.id] = copy ? [base[0] + 0.38 * copy, base[1] - 0.3 * copy, base[2] + 0.22 * copy] : base;
  }
  return result;
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

/**
 * Station 2 · Vectorize × Attention · 星團貪吃蛇. The question's tokens are stars. Each round one star
 * lights up; grab it and the snake's head follows the hand. Touching a star with a strong attention pull
 * from the last one eats it (the body grows, a beam lights, a note rises); a weak one bounces the snake off
 * and costs a segment. Open the hand (or run out of time) and the snake coils into a new star. Between
 * rounds the knob changes the attention head; after three, 塌縮 merges the three new stars.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const { round, phase, head, chains, scores, mergedIds } = state.gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const heads = useMemo(() => attentionHeads(scenario), [scenario]);
  const positions = useMemo(() => starPositions(scenario), [scenario]);
  const tokens = scenario.inputTokens;
  const startId = roundStart(scenario, round);
  const fieldRef = useRef<HTMLDivElement>(null);

  const [chain, setChain] = useState<string[]>([]);
  const [active, setActive] = useState(false);
  const [coiling, setCoiling] = useState<Point | null>(null);
  const [headPos, setHeadPos] = useState<Point | null>(null);
  const [trail, setTrail] = useState<Point[]>([]);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [fx, setFx] = useState<Fx[]>([]);
  const [bounced, setBounced] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [eatenEver, setEatenEver] = useState(false);
  const [demo, setDemo] = useState(false);
  const [mergeDone, setMergeDone] = useState(false);
  const fxIdRef = useRef(0);
  const lastInputRef = useRef(0);
  const bounceRef = useRef<Record<string, number>>({});
  const collapsed = phase === "collapsed";

  const base = (id: string) => toScreen(positions[id]);
  const scoreNow = chainScore(scenario, chain, head);
  const totalScore = scores.reduce((sum, value) => sum + value, 0);

  /** Where each body segment sits: the start star is the head, eaten stars trail behind along its path. */
  const segmentAt = (index: number): Point => {
    if (!headPos) return base(chain[index]);
    if (index === 0) return headPos;
    const at = trail.length - 1 - index * SEGMENT_POINTS;
    return trail[Math.max(0, at)] ?? headPos;
  };
  const starPoint = (id: string): Point => {
    const index = chain.indexOf(id);
    if (coiling && index >= 0) return coiling;
    return index >= 0 ? segmentAt(index) : base(id);
  };

  const fieldRect = () => fieldRef.current?.getBoundingClientRect() ?? null;
  const toField = (cx: number, cy: number): Point | null => {
    const rect = fieldRect();
    return rect ? { x: ((cx - rect.left) / rect.width) * 100, y: ((cy - rect.top) / rect.height) * 100 } : null;
  };
  const distancePx = (a: Point, b: Point) => {
    const rect = fieldRect();
    const w = rect?.width ?? 1000;
    const h = rect?.height ?? 600;
    return Math.hypot(((a.x - b.x) / 100) * w, ((a.y - b.y) / 100) * h);
  };

  const addFx = (point: Point, text: string, tone: Fx["tone"]) => {
    const item = { id: (fxIdRef.current += 1), x: point.x, y: point.y, text, tone };
    setFx((list) => [...list, item]);
    window.setTimeout(() => setFx((list) => list.filter((entry) => entry !== item)), FX_MS);
  };

  const canPlay = ready && phase === "play" && !coiling;

  const grab = (at?: Point) => {
    if (!canPlay || active) return;
    const start = base(startId);
    if (at && distancePx(at, start) > TOUCH_PX * 1.8) {
      setMessage(`先握拳抓住發光的那顆星「${tokenText(scenario, startId)}」。`);
      return;
    }
    playClank();
    setChain([startId]);
    setActive(true);
    setHeadPos(at ?? start);
    setTrail([at ?? start]);
    setStartedAt(performance.now());
    setNow(performance.now());
    setMessage(`抓住了「${tokenText(scenario, startId)}」！帶著它去碰拉得最緊的星。`);
  };

  /** The head moved: grow the trail and check what it touches. */
  const moveHead = (to: Point, currentChain = chain) => {
    if (!active || coiling) return currentChain;
    setHeadPos(to);
    setTrail((points) => {
      const last = points[points.length - 1];
      const gap = last ? Math.hypot(to.x - last.x, to.y - last.y) : 0;
      if (last && gap < TRAIL_STEP) return points;
      // A big jump (fast hand, keyboard, demo) is filled in so the body still lines up behind the head.
      const steps = last ? Math.min(60, Math.floor(gap / TRAIL_STEP)) : 0;
      const filled = Array.from({ length: steps }, (_, index) => ({ x: last.x + ((to.x - last.x) * (index + 1)) / (steps + 1), y: last.y + ((to.y - last.y) * (index + 1)) / (steps + 1) }));
      return [...points, ...filled, to].slice(-(tokens.length + 2) * SEGMENT_POINTS - 2);
    });
    const touched = tokens
      .filter((token) => !currentChain.includes(token.id))
      .map((token) => ({ token, distance: distancePx(to, base(token.id)) }))
      .filter((entry) => entry.distance < TOUCH_PX)
      .sort((a, b) => a.distance - b.distance)[0]?.token;
    if (!touched) return currentChain;
    const outcome = bite(scenario, currentChain, touched.id, head);
    const stamp = performance.now();
    if (outcome.result === "eat") {
      const next = [...currentChain, touched.id];
      setChain(next);
      playNote(next.length - 2);
      setEatenEver(true);
      addFx(base(touched.id), `+${outcome.points}`, "eat");
      setMessage(`吃到「${tokenText(scenario, touched.id)}」！引力 ${pct(outcome.weight)}，蛇變長了。`);
      return next;
    }
    if (outcome.result === "bounce") {
      if (stamp - (bounceRef.current[touched.id] ?? 0) < BOUNCE_COOLDOWN_MS) return currentChain;
      bounceRef.current[touched.id] = stamp;
      playClank();
      setBounced(touched.id);
      window.setTimeout(() => setBounced((id) => (id === touched.id ? null : id)), 500);
      const next = currentChain.length > 1 ? currentChain.slice(0, -1) : currentChain;
      setChain(next);
      addFx(base(touched.id), next.length < currentChain.length ? "彈開！−1" : "彈開！", "bounce");
      setMessage(`「${tokenText(scenario, touched.id)}」的引力太弱（${pct(outcome.weight)}），蛇被彈開${next.length < currentChain.length ? "，少了一節" : ""}。`);
      return next;
    }
    return currentChain;
  };

  /** Hand opens or time runs out: the whole snake coils up and collides into one new star. */
  const openHand = (finalChain = chain) => {
    if (!active || coiling) return;
    setActive(false);
    const points = finalChain.map((_, index) => segmentAt(index));
    const center = points.reduce((sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }), { x: 0, y: 0 });
    setCoiling(center);
    const score = chainScore(scenario, finalChain, head);
    window.setTimeout(() => {
      playCrack();
      addFx(center, finalChain.length > 1 ? `新星 +${score}` : "只有一顆星……", "coil");
      dispatch({ type: "GRAVITY_ROUND_DONE", chain: finalChain, score });
      setCoiling(null);
      setChain([]);
      setHeadPos(null);
      setTrail([]);
      setDemo(false);
      setMessage(null);
    }, reduced ? 200 : COIL_MS);
  };

  const turn = (delta: 1 | -1) => {
    if (!ready || phase !== "await-knob") return;
    dispatch({ type: "GRAVITY_TURN_HEAD", scenario, delta });
  };
  const collapse = () => {
    if (!ready || phase !== "await-collapse") return;
    dispatch({ type: "GRAVITY_COLLAPSE" });
  };

  /** The auto demo after 15 s idle: grab, eat the strongest pulls one by one, then let go. */
  const runDemo = () => {
    if (!canPlay || active) return;
    setDemo(true);
    const path = greedyChain(scenario, startId, head);
    grab();
    path.slice(1).forEach((id, index) => {
      window.setTimeout(() => actionsRef.current.moveHead(base(id)), DEMO_STEP_MS * (index + 1));
    });
    window.setTimeout(() => actionsRef.current.openHand(), DEMO_STEP_MS * path.length + 200);
  };

  /** Keyboard: Space grabs, then sends the head to the strongest pull; Enter opens the hand. */
  const keyStep = () => {
    if (!active) { grab(); return; }
    const next = edibleNext(scenario, chain, head)[0];
    if (next) moveHead(base(next.tokenId));
    else openHand();
  };

  const actionsRef = useRef({ moveHead, openHand, grab, turn, collapse, runDemo, keyStep });
  useEffect(() => { actionsRef.current = { moveHead, openHand, grab, turn, collapse, runDemo, keyStep }; });

  // Round clock and the 15-second idle demo (the knob and 塌縮 also turn by themselves after 15 s).
  useEffect(() => {
    if (!ready || collapsed) return;
    lastInputRef.current = performance.now();
    const timer = window.setInterval(() => {
      const stamp = performance.now();
      setNow(stamp);
      if (demo) return;
      if (stamp - lastInputRef.current < IDLE_DEMO_MS) return;
      lastInputRef.current = stamp;
      if (phase === "play") actionsRef.current.runDemo();
      else if (phase === "await-knob") actionsRef.current.turn(1);
      else if (phase === "await-collapse") actionsRef.current.collapse();
    }, 250);
    return () => window.clearInterval(timer);
  }, [collapsed, demo, phase, ready]);

  // Time's up: the hand opens by itself.
  useEffect(() => {
    if (active && !demo && now - startedAt > ROUND_MS) actionsRef.current.openHand();
  }, [active, demo, now, startedAt]);

  // Nothing strong left to eat: the snake coils by itself.
  useEffect(() => {
    if (!active || demo || coiling || chain.length < 2 || edibleNext(scenario, chain, head).length) return;
    const timer = window.setTimeout(() => actionsRef.current.openHand(), 900);
    return () => window.clearTimeout(timer);
  }, [active, chain, coiling, demo, head, scenario]);

  // 塌縮: the round stars spiral into one; brightness is the total score.
  useEffect(() => {
    if (!collapsed) return;
    const hit = window.setTimeout(() => playCrack(), reduced ? 100 : 1700);
    const timer = window.setTimeout(() => setMergeDone(true), reduced ? 300 : 2400);
    return () => { window.clearTimeout(hit); window.clearTimeout(timer); };
  }, [collapsed, reduced]);

  const toFieldRef = useRef(toField);
  useEffect(() => { toFieldRef.current = toField; });

  // Kinect-style hand events.
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<HandDetail>).detail;
      if (!detail) return;
      lastInputRef.current = performance.now();
      const point = toFieldRef.current(detail.x, detail.y);
      if (!point) return;
      if (detail.phase === "grab") actionsRef.current.grab(point);
      else if (detail.phase === "move") actionsRef.current.moveHead(point);
      else actionsRef.current.openHand();
    };
    window.addEventListener(HAND_EVENT, handle);
    return () => window.removeEventListener(HAND_EVENT, handle);
  }, []);

  // Keyboard stands in for the hand camera (Space / Enter), the head knob (↑ ↓) and the 塌縮 button (Enter).
  useEffect(() => {
    if (!ready) return;
    const handleKey = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, .presenter-panel")) return;
      if (element?.closest("button") && (!element.closest(".gravity-shell") || element.closest(".scene-controls"))) return;
      if (![" ", "Enter", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      if (event.repeat) return;
      lastInputRef.current = performance.now();
      if (event.key === " ") actionsRef.current.keyStep();
      else if (event.key === "Enter") {
        if (phase === "await-collapse") actionsRef.current.collapse();
        else actionsRef.current.openHand();
      } else actionsRef.current.turn(event.key === "ArrowUp" ? 1 : -1);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [phase, ready]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    lastInputRef.current = performance.now();
    if (!canPlay || active) return;
    const point = toField(event.clientX, event.clientY);
    if (!point) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    grab(point);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || demo) return;
    lastInputRef.current = performance.now();
    const point = toField(event.clientX, event.clientY);
    if (point) moveHead(point);
  };
  const onPointerUp = () => { if (active && !demo) openHand(); };

  const headName = heads[head]?.name ?? "";
  const mergedText = mergedIds.map((id) => tokenText(scenario, id));
  const hintLinks = round === 0 && !coiling ? edibleNext(scenario, chain.length ? chain : [startId], head) : [];
  const timeLeft = active ? Math.max(0, Math.ceil((ROUND_MS - (now - startedAt)) / 1000)) : null;
  const power = Math.min(1.8, 0.6 + totalScore / 250);

  useVoiceLine(eatenEver, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(mergeDone, [SYSTEM_LINES.vectorMerged]);
  const systemLine = mergeDone ? "人看的是意思。模型看的是引力。" : eatenEver && !collapsed ? "它們靠得很近。原因：未知。" : null;
  const prompt = phase === "await-knob" ? "轉動旋鈕，換一組宇宙法則" : phase === "await-collapse" ? "按下塌縮" : null;
  const hint = mergeDone
    ? `三顆新星撞成一顆：「${mergedText.join("」「")}」，能量 ${totalScore}。`
    : collapsed
      ? "三顆新星互相繞行、加速……"
      : phase === "await-knob"
        ? `第 ${round + 1} 回合的新星 +${scores[round] ?? 0}。轉動旋鈕（↑ ↓），引力法則會改變，最好走的路也會改變。`
        : phase === "await-collapse"
          ? `三回合完成，總能量 ${totalScore}。按下塌縮（Enter），讓三顆新星撞在一起。`
          : coiling
            ? "整條星蛇捲起來，撞成一顆新星……"
            : demo
              ? "示範中：跟著最強的引力，一顆接一顆。"
              : message ?? `第 ${round + 1} / ${SNAKE_ROUNDS} 回合：握拳抓住發光的「${tokenText(scenario, startId)}」，帶著它去碰拉得最緊的星（滑鼠按住拖曳，或按 Space）。`;

  return (
    <div
      className="scene-shell gravity-shell"
      data-gravity-round={round}
      data-gravity-phase={phase}
      data-gravity-chain={chain.join(",")}
      data-gravity-head={head}
      data-gravity-merged={mergedIds.join(",")}
      data-gravity-done={mergeDone}
    >
      <SceneHeading eyebrow="站 2 · VECTORIZE × ATTENTION 星團引力" title="每個字，都成了一顆星。" />
      <MissionCard
        station="站 2 · 星團引力"
        task={<>問題的每個 token 都燃燒成一顆星。<b>抓住發光的星，牽著它去吃拉得最緊的星。</b></>}
        steps={[
          { text: "握拳抓住發光的星，蛇頭會跟著手走", keys: ["按住拖曳", "Space"], done: eatenEver || chains.length > 0 },
          { text: "碰到引力強的星就吃掉、變長；引力弱的會彈開、少一節", done: eatenEver },
          { text: "張開手，整條蛇捲起來撞成新星", keys: ["放開", "Enter"], done: chains.length > 0 },
          { text: `回合之間轉動旋鈕換法則，共 ${SNAKE_ROUNDS} 回合（${chains.length} / ${SNAKE_ROUNDS}）`, keys: ["↑", "↓"], done: chains.length >= SNAKE_ROUNDS },
          { text: "最後按下塌縮，三顆新星合成一顆", keys: ["Enter"], done: mergeDone },
        ]}
        learned="對模型來說，字與字之間的關係是算出來的引力（注意力權重）。換一個注意力頭，引力就換一套，最順的路也跟著改變；模型把拉得最緊的字融合成帶有上下文的新表示。"
        showLearned={mergeDone}
      />

      <div
        ref={fieldRef}
        className={`gravity-field is-snake${active ? " is-warped" : ""}${collapsed ? " is-collapsing" : ""}${mergeDone ? " is-merged" : ""}`}
        data-entry-target="true"
        data-entry-order="1"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <svg className="gravity-beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {hintLinks.map((link) => {
            const from = starPoint(chain.length ? chain[chain.length - 1] : startId);
            const to = base(link.tokenId);
            return <line key={`hint-${link.tokenId}`} className="is-hint" x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ strokeWidth: 0.5 + link.weight * 8 }} />;
          })}
          {chain.slice(1).map((id, index) => {
            const from = starPoint(chain[index]);
            const to = starPoint(id);
            return <line key={`beam-${chain[index]}-${id}`} className="is-strongest" x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ strokeWidth: 3 }} />;
          })}
        </svg>
        {scenario.vectorSpace.words.map((word) => {
          const point = toScreen(word.position);
          return <span key={word.text} className="ref-star" style={{ left: `${point.x}%`, top: `${point.y}%`, opacity: 0.16 }}>{word.text}</span>;
        })}
        {tokens.map((token) => {
          const inChain = chain.includes(token.id);
          const isHead = chain[0] === token.id;
          const point = starPoint(token.id);
          const isStart = token.id === startId && phase === "play" && !active && !coiling;
          const isMerged = mergedIds.includes(token.id);
          const wasBounced = bounced === token.id;
          return (
            <span
              key={token.id}
              role="img"
              className={`star${isHead ? " is-grabbed is-head" : ""}${inChain && !isHead ? " is-body" : ""}${isStart ? " is-suggested is-start" : ""}${wasBounced ? " is-bounced" : ""}${coiling && inChain ? " is-coiling" : ""}${isMerged ? " is-merging" : ""}${collapsed && !isMerged ? " is-faded" : ""}`}
              style={{ left: `${point.x}%`, top: `${point.y}%`, zIndex: isHead ? 120 : inChain ? 110 : 80, ["--glow" as string]: inChain || isStart ? 1 : 0.45, ["--spiral" as string]: isMerged ? mergedIds.indexOf(token.id) : -1 }}
              aria-label={`${token.text.trim()}，編號 ${token.tokenId}${isHead ? "（蛇頭）" : inChain ? "（蛇身）" : ""}${isStart ? "（發光，可以抓）" : ""}`}
              data-transition-item="true"
              data-transition-id={`gravity-${token.id}`}
              data-transition-role={isMerged ? "retained" : "discarded"}
              data-transition-source="dom"
            >
              <i aria-hidden="true" />
              <strong>{token.text.trim()}</strong>
              <small>#{token.tokenId}</small>
            </span>
          );
        })}
        {coiling && <div className="snake-coil" style={{ left: `${coiling.x}%`, top: `${coiling.y}%`, ["--size" as string]: `${40 + scoreNow * 1.4}px` }} aria-hidden="true" />}
        <div className="gravity-fx" aria-hidden="true">
          {fx.map((item) => <span key={item.id} className={`fx-text is-${item.tone === "eat" ? "hit" : item.tone === "bounce" ? "miss" : "combo"}`} style={{ left: `${item.x}%`, top: `${item.y - 6}%` }}>{item.text}</span>)}
        </div>
        {chains.length > 0 && !collapsed && (
          <ol className="round-stars" aria-label="每回合的新星">
            {chains.map((roundChain, index) => (
              <li key={index}>
                <i aria-hidden="true" style={{ ["--size" as string]: `${14 + scores[index] * 0.25}px` }} />
                <b>新星 {index + 1}</b>
                <small>{roundChain.map((id) => tokenText(scenario, id)).join("")} · {scores[index]}</small>
              </li>
            ))}
          </ol>
        )}
        {collapsed && (
          <div className={`new-star${mergeDone ? " is-born" : ""}`} style={{ ["--power" as string]: power }} aria-live="polite" data-transition-item="true" data-transition-id="gravity-new-star" data-transition-role="retained" data-transition-source="dom">
            <span className="shockwave" aria-hidden="true" />
            <i aria-hidden="true" />
            {mergeDone && <strong>{mergedText.join(" · ")}</strong>}
            {mergeDone && <small>能量 {totalScore} · 帶著上下文的新語意節點</small>}
          </div>
        )}
      </div>

      <div className="gravity-console" data-entry-target="true" data-entry-order="3">
        {systemLine && <p className="system-line" role="status"><span>系統</span>{systemLine}</p>}
        {prompt && <p className="gravity-prompt">{prompt}</p>}
        <p className="interaction-hint">
          {hint}
          {timeLeft !== null && <span className="round-clock"> · 剩 {timeLeft} 秒 · {scoreNow} 分</span>}
        </p>
        <div className="gravity-controls">
          <div className={`head-knob${phase === "await-knob" ? " is-prompt" : ""}`} role="group" aria-label="注意力頭旋鈕">
            <button type="button" className="dial-step" aria-label="旋鈕往回轉" disabled={!ready || phase !== "await-knob"} onClick={() => turn(-1)}>◀</button>
            <span className="knob-face" style={{ ["--turn" as string]: `${(head / heads.length) * 360}deg` }} aria-live="polite">
              <i aria-hidden="true" />
              <b>注意力頭 {head + 1}</b>
              <small>法則：{headName}（示意）</small>
            </span>
            <button type="button" className="dial-step" aria-label="旋鈕往前轉" disabled={!ready || phase !== "await-knob"} onClick={() => turn(1)}>▶</button>
          </div>
          <button type="button" className={`collapse-button${phase === "await-collapse" ? " is-prompt" : ""}`} disabled={!ready || phase !== "await-collapse"} onClick={collapse}>塌縮</button>
        </div>
      </div>
      <div className="scene-controls" data-entry-target="true" data-entry-order="4">
        <button type="button" className="primary-button" disabled={!ready || !mergeDone} onClick={() => dispatch({ type: "REQUEST_TRANSITION", target: "generation" })}>
          {mergeDone ? "新星射向站 3" : "塌縮之後才能前進"}
        </button>
      </div>
    </div>
  );
}
