import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { pairingDone, perfectFits } from "../app/experienceReducer";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, tokenText } from "../data/attention";
import {
  bestKey, blendHue, focusSetup, IDLE_DEMO_MS, MAX_TRIES, nextCandidates, PAIR_GOAL, pairFit, parallelPulls, playableQueries, sideOrder, tokenHue, type PairResult,
} from "../data/starGravity";
import { playClank, playCrack, playNote } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

/**
 * Any other input (a Kinect hand tracker with fist detection, say) can drive this station by dispatching
 * `window.dispatchEvent(new CustomEvent(HAND_EVENT, { detail: { phase, x, y } }))` in screen (client) pixels:
 * "grab" = the fist closes on a piece, "move" = the piece follows the hand, "open" = let go (in the middle to pair).
 * After the pairing, "grab" presses the big button.
 */
export const HAND_EVENT = "before-the-answer:hand";
export interface HandDetail { phase: "grab" | "move" | "open"; x: number; y: number }

interface Point { x: number; y: number }
type Side = "q" | "k";
interface Drag { side: Side; id: string; at: Point }

interface Actions {
  grabAt: (point: Point) => void;
  dragTo: (point: Point) => void;
  drop: () => void;
  pressButton: () => void;
  tryPair: (queryId: string, keyId: string) => void;
  runDemo: () => void;
}
const NO_ACTIONS: Actions = { grabAt: () => {}, dragTo: () => {}, drop: () => {}, pressButton: () => {}, tryPair: () => {}, runDemo: () => {} };

/** The middle of the field, where a Query and a Key meet. */
const MEET_X = 50;
const MEET_Y = 46;
/** Drop zone around the middle (in % of the field width). */
const ZONE = { left: 28, right: 72 };
/** How close (in % of the width) the hand must be to a piece to pick it up. */
const PICK_RADIUS = 7;
const ROW_Y = 16;
const DROP_MS = 1300;
const BOOM_MS = 500;
const RESULT_MS = 2200;
const DEMO_STEP_MS = 2600;
const EVERYONE_MS = 6500;
const DRAW_MS = 1800;
const HEAD_HUES = [190, 40, 320];

const pct = (value: number) => `${Math.round(value * 100)}%`;
const hsl = (hue: number | null, light = 66) => (hue === null ? "rgb(233, 238, 244)" : `hsl(${hue} 88% ${light}%)`);

/** Query half: a body with a tab (凸) on its right. 114 × 56, the body is 0..100. */
const Q_PATH = "M6 0 H100 V17 C116 15 116 41 100 39 V56 H6 Q0 56 0 50 V6 Q0 0 6 0 Z";
/** Key half: a body with a notch (凹) on its left. 114 × 56, the body is 14..114. */
const K_PATH = "M14 0 H108 Q114 0 114 6 V50 Q114 56 108 56 H14 V39 C30 41 30 15 14 17 Z";

/**
 * Station 2 · Vectorize × Attention · 星團引力.
 * The tokens cut at station 1 fall into the middle and explode. Each splits into a Query half (凸, what it looks
 * for) flying left and a Key half (凹, what it offers) flying right, both coloured by the token's (illustrative)
 * embedding. The visitor drags one Query and one Key to the middle: how snugly they fit is the attention weight
 * (Q·K after softmax). A best fit sends the Key's Value into the Query as light; the stars never merge. After
 * three perfect fits: every Query meets every Key at once, under several heads in parallel; and from the last
 * token the next token comes out as a probability over candidates, handed to station 3.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const gravity = state.gravity;
  const { phase, pairs } = gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const tokens = scenario.inputTokens;
  const order = useMemo(() => sideOrder(scenario), [scenario]);
  const setup = useMemo(() => focusSetup(scenario), [scenario]);
  const queries = useMemo(() => playableQueries(scenario), [scenario]);
  const hueOf = useMemo(() => {
    const map = new Map(tokens.map((token) => [token.id, tokenHue(scenario, token.id)]));
    return (id: string) => map.get(id) ?? 200;
  }, [scenario, tokens]);
  const text = (id: string) => tokenText(scenario, id);

  const fieldRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<Actions>(NO_ACTIONS);
  const lastInputRef = useRef(0);

  const [boom, setBoom] = useState(false);
  const [scattered, setScattered] = useState(false);
  const [seatQ, setSeatQ] = useState<string | null>(null);
  const [seatK, setSeatK] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [result, setResult] = useState<PairResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cursorQ, setCursorQ] = useState(0);
  const [cursorK, setCursorK] = useState(1);
  const [demo, setDemo] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const found = perfectFits(pairs);
  const done = pairingDone(pairs);
  const finished = phase === "predicted" && drawn;

  const fieldRect = () => fieldRef.current?.getBoundingClientRect() ?? null;
  const toField = (cx: number, cy: number): Point | null => {
    const rect = fieldRect();
    return rect && rect.width > 0 ? { x: ((cx - rect.left) / rect.width) * 100, y: ((cy - rect.top) / rect.height) * 100 } : null;
  };

  /** Where each half rests after the explosion: Queries on the left, Keys on the right, ordered by the embedding. */
  const home = (side: Side, id: string): Point => {
    const index = order.indexOf(id);
    const y = 11 + (index * 78) / Math.max(1, order.length - 1);
    const wobble = ((index % 2) * 2 - 1) * 2.5;
    return side === "q" ? { x: 11 + wobble, y } : { x: 89 - wobble, y };
  };
  const meetGap = result ? 0.4 + (1 - result.relative) * 6 : 1.2;
  const piecePoint = (side: Side, id: string): Point => {
    if (drag && drag.side === side && drag.id === id) return drag.at;
    if (side === "q" && seatQ === id) return { x: MEET_X - meetGap, y: MEET_Y };
    if (side === "k" && seatK === id) return { x: MEET_X + meetGap, y: MEET_Y };
    if (phase === "fall" || !scattered) return { x: MEET_X, y: MEET_Y };
    return home(side, id);
  };

  /* ---------- Fall and explode ---------- */

  useEffect(() => {
    if (!ready || phase !== "fall") return;
    const hit = window.setTimeout(() => { setBoom(true); playCrack(); }, reduced ? 150 : DROP_MS);
    const split = window.setTimeout(() => dispatch({ type: "GRAVITY_EXPLODED" }), reduced ? 350 : DROP_MS + BOOM_MS);
    return () => { window.clearTimeout(hit); window.clearTimeout(split); };
  }, [dispatch, phase, ready, reduced]);

  // The halves fly out from the middle one frame after they appear there.
  useEffect(() => {
    if (phase !== "pair" || scattered) return;
    const timer = window.setTimeout(() => setScattered(true), 40);
    return () => window.clearTimeout(timer);
  }, [phase, scattered]);

  /* ---------- Pairing ---------- */

  const tryPair = (queryId: string, keyId: string) => {
    if (!ready || phase !== "pair" || done || result) return;
    if (queryId === keyId) {
      setMessage(`同一個字的 Q 和 K 不用配，換另一個字的 Key 試試。`);
      setSeatK(null);
      return;
    }
    const pair = pairFit(scenario, queryId, keyId);
    setSeatQ(queryId);
    setSeatK(keyId);
    setResult(pair);
    setMessage(null);
    if (pair.best) playNote(found.length + 2); else playClank();
    dispatch({ type: "GRAVITY_PAIR", scenario, queryId, keyId });
  };

  // The pair shows its fit for a moment, then both halves fly home.
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => { setResult(null); setSeatQ(null); setSeatK(null); }, reduced ? 500 : RESULT_MS);
    return () => window.clearTimeout(timer);
  }, [reduced, result]);

  const seat = (side: Side, id: string) => {
    if (side === "q") {
      setSeatQ(id);
      if (seatK) tryPair(id, seatK);
    } else {
      setSeatK(id);
      if (seatQ) tryPair(seatQ, id);
    }
  };

  const pieceAt = (point: Point): { side: Side; id: string } | null => {
    const rect = fieldRect();
    const aspect = rect && rect.width > 0 ? rect.height / rect.width : 0.6;
    let best: { side: Side; id: string; d: number } | null = null;
    for (const side of ["q", "k"] as const) {
      for (const id of order) {
        const at = piecePoint(side, id);
        const d = Math.hypot(point.x - at.x, (point.y - at.y) * aspect);
        if (d < PICK_RADIUS && (!best || d < best.d)) best = { side, id, d };
      }
    }
    return best ? { side: best.side, id: best.id } : null;
  };

  const grabAt = (point: Point) => {
    if (!ready || phase !== "pair" || result || done) return;
    const piece = pieceAt(point);
    if (!piece) return;
    if (piece.side === "q" && seatQ === piece.id) setSeatQ(null);
    if (piece.side === "k" && seatK === piece.id) setSeatK(null);
    const next = { ...piece, at: point };
    dragRef.current = next;
    setDrag(next);
    setMessage(null);
  };
  const dragTo = (point: Point) => {
    const current = dragRef.current;
    if (!current) return;
    const next = { ...current, at: point };
    dragRef.current = next;
    setDrag(next);
  };
  const drop = () => {
    const current = dragRef.current;
    if (!current) return;
    dragRef.current = null;
    setDrag(null);
    if (current.at.x > ZONE.left && current.at.x < ZONE.right) seat(current.side, current.id);
  };

  /* ---------- The reveal ---------- */

  const pressButton = () => {
    if (!ready) return;
    if (phase === "pair") {
      if (!done) { setMessage(`再找 ${PAIR_GOAL - found.length} 組完美契合，才能看全部的配對。`); return; }
      dispatch({ type: "GRAVITY_ALL_QUERY" });
    } else if (phase === "everyone") dispatch({ type: "GRAVITY_PREDICT", scenario });
  };

  useEffect(() => {
    if (phase !== "everyone") return;
    const timer = window.setTimeout(() => dispatch({ type: "GRAVITY_PREDICT", scenario }), reduced ? 900 : EVERYONE_MS);
    return () => window.clearTimeout(timer);
  }, [dispatch, phase, reduced, scenario]);

  useEffect(() => {
    if (phase !== "predicted") return;
    const timer = window.setTimeout(() => { setDrawn(true); playNote(5); }, reduced ? 300 : DRAW_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reduced]);

  /* ---------- Idle demo ---------- */

  const runDemo = () => {
    if (ready && phase === "pair" && !done) setDemo(true);
  };

  // The demo pairs each not-yet-found query with its best key, then opens the reveal.
  useEffect(() => {
    if (!demo) return;
    const timer = window.setInterval(() => {
      if (result) return;
      if (done) {
        setDemo(false);
        actionsRef.current.pressButton();
        return;
      }
      const next = [setup.targetId, ...queries].find((id) => !found.some((pair) => pair.queryId === id));
      if (next) actionsRef.current.tryPair(next, bestKey(scenario, next));
    }, reduced ? 700 : DEMO_STEP_MS);
    return () => window.clearInterval(timer);
  }, [demo, done, found, queries, reduced, result, scenario, setup.targetId]);

  useEffect(() => {
    if (!ready || phase !== "pair") return;
    lastInputRef.current = performance.now();
    const timer = window.setInterval(() => {
      if (performance.now() - lastInputRef.current < IDLE_DEMO_MS) return;
      lastInputRef.current = performance.now();
      actionsRef.current.runDemo();
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase, ready]);

  /** Any input from the visitor: reset the idle clock and stop a running demo. */
  const touched = () => {
    lastInputRef.current = performance.now();
    setDemo(false);
  };

  useEffect(() => { actionsRef.current = { grabAt, dragTo, drop, pressButton, tryPair, runDemo }; });
  const toFieldRef = useRef(toField);
  useEffect(() => { toFieldRef.current = toField; });
  const touchedRef = useRef(touched);
  useEffect(() => { touchedRef.current = touched; });
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  // Kinect-style hand events.
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<HandDetail>).detail;
      if (!detail) return;
      touchedRef.current();
      const point = toFieldRef.current(detail.x, detail.y);
      if (!point) return;
      if (phaseRef.current !== "pair") { if (detail.phase === "grab") actionsRef.current.pressButton(); return; }
      if (detail.phase === "grab") actionsRef.current.grabAt(point);
      else if (detail.phase === "move") actionsRef.current.dragTo(point);
      else actionsRef.current.drop();
    };
    window.addEventListener(HAND_EVENT, handle);
    return () => window.removeEventListener(HAND_EVENT, handle);
  }, []);

  // Keyboard: ↑ ↓ choose a Query, ← → choose a Key, Space pairs them, Enter is the big button.
  const cursorRef = useRef({ q: cursorQ, k: cursorK });
  useEffect(() => { cursorRef.current = { q: cursorQ, k: cursorK }; }, [cursorK, cursorQ]);
  useEffect(() => {
    if (!ready) return;
    const keys = [" ", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    const down = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, .presenter-panel")) return;
      if (element?.closest("button") && (!element.closest(".gravity-shell") || element.closest(".scene-controls"))) return;
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      if (event.repeat) return;
      touchedRef.current();
      const count = order.length;
      if (event.key === "Enter") actionsRef.current.pressButton();
      else if (event.key === "ArrowUp") setCursorQ((value) => (value - 1 + count) % count);
      else if (event.key === "ArrowDown") setCursorQ((value) => (value + 1) % count);
      else if (event.key === "ArrowLeft") setCursorK((value) => (value - 1 + count) % count);
      else if (event.key === "ArrowRight") setCursorK((value) => (value + 1) % count);
      else if (event.key === " " && phaseRef.current === "pair") actionsRef.current.tryPair(order[cursorRef.current.q], order[cursorRef.current.k]);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [order, ready]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    touched();
    const point = toField(event.clientX, event.clientY);
    if (!point) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    grabAt(point);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const point = toField(event.clientX, event.clientY);
    if (point) dragTo(point);
  };
  const onPointerUp = () => drop();

  /* ---------- What to show ---------- */

  const inRow = phase === "everyone" || phase === "predicted";
  const rowIds = tokens.map((token) => token.id);
  const rowPoint = (id: string): Point => ({ x: 10 + (rowIds.indexOf(id) * 80) / Math.max(1, rowIds.length - 1), y: ROW_Y });
  const heads = attentionHeads(scenario);
  const headCount = Math.min(3, heads.length);
  const pulls = useMemo(() => parallelPulls(scenario, Math.min(3, attentionHeads(scenario).length)), [scenario]);
  const candidates = useMemo(() => nextCandidates(scenario), [scenario]);
  const lastId = rowIds[rowIds.length - 1];
  const picked = gravity.picked || scenario.answer.tokens[0];
  const everyoneHue = (id: string) => {
    const mine = pulls.filter((pull) => pull.from === id);
    return blendHue(Object.fromEntries([[id, 1], ...mine.map((pull) => [pull.to, pull.weight])]), hueOf);
  };
  const candidatePoint = (index: number): Point => {
    const spread = Math.min(70, candidates.length * 13);
    return { x: 50 - spread / 2 + (index * spread) / Math.max(1, candidates.length - 1), y: 66 + Math.abs(index - (candidates.length - 1) / 2) * 2.2 };
  };
  /** The Query halves that already found their best Key glow. */
  const solved = (id: string) => found.some((pair) => pair.queryId === id);

  useVoiceLine(found.length > 0, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(phase === "everyone", SYSTEM_LINES.vectorAttention);
  useVoiceLine(finished, [SYSTEM_LINES.vectorMerged]);
  const systemLine = finished ? SYSTEM_LINES.vectorMerged.text : found.length > 0 && phase === "pair" ? SYSTEM_LINES.vectorFirstBeam.text : null;

  const buttonLabel = phase === "pair" || phase === "fall" ? "看全部的配對" : phase === "everyone" ? "預測下一個字" : "完成";
  const buttonOn = ready && ((phase === "pair" && done) || phase === "everyone");
  const prompt = phase === "pair" && done && !result ? "按下按鈕，看全部的配對" : null;
  const resultLine = result
    ? `「${text(result.queryId)}」的 Q 碰上「${text(result.keyId)}」的 K：契合度 ${pct(result.fit)}。${result.best ? "完美契合！這是它最在意的字，「" + text(result.keyId) + "」的資訊（Value）流進了「" + text(result.queryId) + "」。" : result.relative > 0.6 ? "還不錯，但還有更契合的 Key。" : "卡不太進去，這兩個字在這句話裡不太互相注意。"}`
    : null;
  const hint = (() => {
    if (message) return message;
    if (phase === "fall") return boom ? "撞上了！每個字炸成兩半……" : "切好的字掉進星空……";
    if (phase === "pair") {
      if (resultLine) return resultLine;
      if (demo) return "示範中：幫每個 Query 找到最契合的 Key。";
      if (done) return found.length >= PAIR_GOAL ? `找到 ${found.length} 組完美契合。` : `試了 ${pairs.length} 次，先看看 AI 怎麼配。`;
      return `每個字炸成兩半：左邊是 Query（凸，它在找什麼），右邊是 Key（凹，它能給什麼）。各拉一塊到中間，看卡得多緊（滑鼠拖曳，或 ↑ ↓ 選 Q、← → 選 K、Space 配對）。完美契合 ${found.length} / ${PAIR_GOAL}。`;
    }
    if (phase === "everyone") return "其實每個 Query 都在同一瞬間跟所有 Key 配對，算出每個字該注意誰；還有好幾組注意力頭同時在算（例如：一組偏結構、一組偏情緒），結果疊在一起。真實模型會把這件事重複幾十層。";
    return drawn
      ? `從最後一個 token「${text(lastId)}」算出下一個字的機率，抽中了「${picked}」。它是答案的第一個字，帶去站 3。`
      : `從最後一個 token「${text(lastId)}」出發：模型算出的不是一個字，而是一整排候選字的機率……`;
  })();

  const renderPiece = (side: Side, id: string) => {
    const at = piecePoint(side, id);
    const seated = (side === "q" ? seatQ : seatK) === id && !(drag && drag.side === side && drag.id === id);
    const dragging = drag?.side === side && drag.id === id;
    const cursor = phase === "pair" && (side === "q" ? order[cursorQ] : order[cursorK]) === id;
    const fit = seated && result ? (result.best ? " is-perfect" : " is-loose") : "";
    return (
      <span
        key={`${side}-${id}`}
        role="img"
        className={`qk-piece is-${side}${seated ? " is-seated" : ""}${dragging ? " is-dragging" : ""}${cursor ? " is-cursor" : ""}${side === "q" && solved(id) ? " is-solved" : ""}${fit}`}
        style={{ left: `${at.x}%`, top: `${at.y}%`, ["--hue" as string]: hueOf(id), ["--piece" as string]: hsl(hueOf(id)) }}
        aria-label={`${text(id)} 的 ${side === "q" ? "Query（凸）" : "Key（凹）"}${side === "q" && solved(id) ? "（已找到最契合的 Key）" : ""}`}
        data-transition-item="true"
        data-transition-id={`gravity-${side}-${id}`}
        data-transition-role="discarded"
        data-transition-source="dom"
      >
        <svg viewBox="0 0 114 56" aria-hidden="true"><path d={side === "q" ? Q_PATH : K_PATH} /></svg>
        <strong>{text(id)}</strong>
        <small>{side === "q" ? "Q" : "K"}</small>
      </span>
    );
  };

  return (
    <div
      className="scene-shell gravity-shell"
      data-gravity-phase={phase}
      data-gravity-pairs={pairs.map((pair) => `${pair.queryId}>${pair.keyId}`).join(",")}
      data-gravity-perfect={found.length}
      data-gravity-reading={gravity.reading}
      data-gravity-picked={gravity.picked}
      data-gravity-done={finished}
    >
      <SceneHeading eyebrow="站 2 · VECTORIZE × ATTENTION 星團引力" title={inRow ? "每個字，同時在找每個字。" : "把兩半拼起來。"} />
      <MissionCard
        station="站 2 · 星團引力"
        task={<>每個字炸成兩半：<b>Query（凸）</b>在左、<b>Key（凹）</b>在右。拉到中間配對，找出卡得最緊的組合。</>}
        steps={[
          { text: "看切好的字掉進來、炸成兩半", done: phase !== "fall" },
          { text: "各拉一塊 Q 和 K 到中間配對", keys: ["拖曳", "↑ ↓", "← →", "Space"], done: pairs.length > 0 },
          { text: `找出完美契合（${Math.min(found.length, PAIR_GOAL)} / ${PAIR_GOAL}）`, done: done },
          { text: "按下按鈕，看全部的配對", keys: ["Enter"], done: inRow },
          { text: "看下一個字從候選機率裡被抽出來", done: finished },
        ]}
        learned="顏色是每個字的向量：意思越像，顏色越接近（示意）。注意力是每個字拿自己的 Query 去比對所有字的 Key，越契合就吸收越多對方的資訊（Value），字和字不會合併。AI 不懂意思，它的配法來自它讀過的大量文字。"
        showLearned={finished}
      />

      <div
        ref={fieldRef}
        className={`gravity-field qk-field is-${phase}${boom ? " is-boom" : ""}${scattered ? " is-scattered" : ""}${drag ? " is-dragging" : ""}`}
        data-entry-target="true"
        data-entry-order="1"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {phase === "fall" && (
          <div className="fall-row" aria-label="切好的字">
            {tokens.map((token, index) => (
              <span key={token.id} className="fall-token" style={{ ["--i" as string]: index, ["--piece" as string]: hsl(hueOf(token.id)) }}>{token.text.trim()}</span>
            ))}
          </div>
        )}
        {(phase === "fall" && boom) && <span className="qk-boom" aria-hidden="true" />}

        {phase === "pair" && (
          <>
            <p className="qk-side is-q" aria-hidden="true">Query · 它在找什麼</p>
            <p className="qk-side is-k" aria-hidden="true">Key · 它能給什麼</p>
            <div className={`qk-socket${drag ? " is-open" : ""}`} style={{ left: `${MEET_X}%`, top: `${MEET_Y}%` }} aria-hidden="true" />
            {order.map((id) => renderPiece("q", id))}
            {order.map((id) => renderPiece("k", id))}
            {result && (
              <div className={`qk-result${result.best ? " is-perfect" : ""}`} role="status" style={{ ["--piece" as string]: hsl(hueOf(result.keyId)) }}>
                <b>{pct(result.fit)}</b>
                <span>{result.best ? "完美契合" : result.relative > 0.6 ? "差一點" : "卡不進去"}</span>
                {result.best && result.queryId === setup.targetId && gravity.reading && <em>「{text(result.queryId)}」讀成：{gravity.reading}</em>}
              </div>
            )}
            {pairs.length > 0 && (
              <ol className="qk-found" aria-label="配過的組合">
                {pairs.slice(-MAX_TRIES).map((pair, index) => (
                  <li key={index} className={pair.best ? "is-perfect" : ""}>{text(pair.queryId)} ← {text(pair.keyId)} <small>{pct(pair.fit)}</small></li>
                ))}
              </ol>
            )}
          </>
        )}

        {inRow && (
          <>
            <svg className="gravity-beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {phase === "everyone" && pulls.map((pull) => {
                const from = rowPoint(pull.from);
                const to = rowPoint(pull.to);
                const lift = 6 + pull.head * 7 + Math.abs(rowIds.indexOf(pull.to) - rowIds.indexOf(pull.from)) * 2.5;
                return <path key={`${pull.from}-${pull.head}`} className="is-flow is-head" d={`M ${from.x} ${from.y} Q ${(from.x + to.x) / 2} ${from.y + lift * 2} ${to.x} ${to.y}`} style={{ stroke: `hsl(${HEAD_HUES[pull.head % HEAD_HUES.length]} 90% 66%)`, strokeWidth: 0.5 + pull.weight * 6, animationDelay: `${pull.head * 0.25}s` }} />;
              })}
              {phase === "predicted" && candidates.map((candidate, index) => {
                const from = rowPoint(lastId);
                const to = candidatePoint(index);
                return <line key={candidate.text} className={`is-flow${drawn && candidate.picked ? " is-picked" : ""}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ stroke: drawn && !candidate.picked ? "rgba(233,238,244,.18)" : hsl(hueOf(lastId)), strokeWidth: 0.4 + candidate.probability * 8 }} />;
              })}
            </svg>
            {rowIds.map((id) => (
              <span
                key={id}
                role="img"
                className={`star focus-star${phase === "everyone" ? " is-querying" : ""}${phase === "predicted" && id === lastId ? " is-last" : ""}`}
                style={{ left: `${rowPoint(id).x}%`, top: `${ROW_Y}%`, zIndex: 90, ["--glow" as string]: 1, ["--star-color" as string]: phase === "everyone" ? hsl(everyoneHue(id)) : hsl(hueOf(id)) }}
                aria-label={text(id)}
                data-transition-item="true"
                data-transition-id={`gravity-${id}`}
                data-transition-role="discarded"
                data-transition-source="dom"
              >
                <i aria-hidden="true" />
                <strong>{text(id)}</strong>
                {phase === "predicted" && id === lastId && <small>最後一個 token</small>}
              </span>
            ))}
            {phase === "everyone" && (
              <ul className="head-legend" aria-label="同時進行的注意力頭">
                {heads.slice(0, headCount).map((head, index) => <li key={head.name} style={{ ["--head" as string]: `hsl(${HEAD_HUES[index]} 90% 66%)` }}>注意力頭 {index + 1}{index > 0 ? `（例如：${head.name}）` : ""}</li>)}
                <li className="is-sum">同時算，再疊加</li>
              </ul>
            )}
            {phase === "predicted" && candidates.map((candidate, index) => {
              const point = candidatePoint(index);
              return (
                <span key={candidate.text} role="img" className={`star candidate-star${drawn ? (candidate.picked ? " is-picked" : " is-dropped") : ""}`} style={{ left: `${point.x}%`, top: `${point.y}%`, ["--size" as string]: `${14 + candidate.probability * 70}px`, ["--star-color" as string]: hsl(hueOf(lastId)) }} aria-label={`候選字 ${candidate.text}，機率 ${pct(candidate.probability)}${drawn && candidate.picked ? "（抽中）" : ""}`} data-transition-item="true" data-transition-id={candidate.picked ? "gravity-next-token" : `gravity-candidate-${index}`} data-transition-role={candidate.picked ? "retained" : "discarded"} data-transition-source="dom">
                  <i aria-hidden="true" />
                  <strong>{candidate.text}</strong>
                  <small>{pct(candidate.probability)}</small>
                </span>
              );
            })}
          </>
        )}
      </div>

      <div className="gravity-console" data-entry-target="true" data-entry-order="3">
        {systemLine && <p className="system-line" role="status"><span>系統</span>{systemLine}</p>}
        {prompt && <p className="gravity-prompt">{prompt}</p>}
        <p className="interaction-hint">{hint}</p>
        <div className="gravity-controls">
          <button type="button" className={`collapse-button${prompt ? " is-prompt" : ""}`} disabled={!buttonOn} onClick={() => { touched(); pressButton(); }}>{buttonLabel}</button>
        </div>
      </div>
      <div className="scene-controls" data-entry-target="true" data-entry-order="4">
        <button type="button" className="primary-button" disabled={!ready || !finished} onClick={() => dispatch({ type: "REQUEST_TRANSITION", target: "generation" })}>
          {finished ? `帶著「${picked}」去站 3` : "抽出下一個字之後才能前進"}
        </button>
      </div>
    </div>
  );
}
