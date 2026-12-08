import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { pairingDone } from "../app/experienceReducer";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, tokenText } from "../data/attention";
import {
  blendHue, focusSetup, IDLE_DEMO_MS, nextCandidates, pairSimilarity, parallelPulls, SNAP_SIMILARITY, synonymOrder, synonymPairs, tokenHue,
} from "../data/starGravity";
import { playClank, playCrack, playNote } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

/**
 * Any other input (a Kinect hand tracker with fist detection, say) can drive this station by dispatching
 * `window.dispatchEvent(new CustomEvent(HAND_EVENT, { detail: { phase, x, y } }))` in screen (client) pixels:
 * "grab" = the fist closes on a piece, "move" = the piece follows the hand, "open" = let go (on a piece of the
 * other side to fit them). After the pairing, "grab" presses the big button.
 */
export const HAND_EVENT = "before-the-answer:hand";
export interface HandDetail { phase: "grab" | "move" | "open"; x: number; y: number }

interface Point { x: number; y: number }
/** "w" = a cut word (left, with a tab 凸) · "s" = a synonym (right, with a notch 凹). */
type Side = "w" | "s";
interface Drag { side: Side; id: string; at: Point }
interface Miss { tokenId: string; synonymOf: string; similarity: number }

interface Actions {
  grabAt: (point: Point) => void;
  dragTo: (point: Point) => void;
  drop: () => void;
  pressButton: () => void;
  tryMatch: (tokenId: string, synonymOf: string) => void;
  runDemo: () => void;
}
const NO_ACTIONS: Actions = { grabAt: () => {}, dragTo: () => {}, drop: () => {}, pressButton: () => {}, tryMatch: () => {}, runDemo: () => {} };

const CENTER_X = 50;
const BURST_Y = 46;
const LEFT_X = 13;
const RIGHT_X = 87;
/** How close (in % of the width) the hand must be to a piece to pick it up, or to drop onto it. */
const PICK_RADIUS = 7;
const DROP_RADIUS = 11;
const ROW_Y = 16;
const DROP_MS = 1300;
const BOOM_MS = 500;
const MISS_MS = 1400;
const DEMO_STEP_MS = 2200;
const EVERYONE_MS = 7500;
const DRAW_MS = 1800;
const HEAD_HUES = [190, 40, 320];

const pct = (value: number) => `${Math.round(value * 100)}%`;
const hsl = (hue: number | null, light = 66) => (hue === null ? "rgb(233, 238, 244)" : `hsl(${hue} 88% ${light}%)`);
const rowY = (index: number, count: number) => 14 + (index * 70) / Math.max(1, count - 1);

/** The tab (凸) outline of each shape, from (100,17) down to (100,39), in a 114 × 56 piece. */
function tabPoints(shape: number): Array<[number, number]> {
  const steps = (count: number, f: (t: number) => [number, number]) => Array.from({ length: count + 1 }, (_, i) => f(i / count));
  switch (shape % 5) {
    case 0: return steps(12, (t) => [100 + 15 * Math.sin(Math.PI * t), 17 + 22 * t]);
    case 1: return [[100, 17], [114, 28], [100, 39]];
    case 2: return [[100, 19], [112, 19], [112, 37], [100, 37], [100, 39]];
    case 3: return steps(16, (t) => [100 + 12 * Math.abs(Math.sin(2 * Math.PI * t)), 17 + 22 * t]);
    default: return [[100, 22], [113, 15], [113, 41], [100, 34], [100, 39]];
  }
}
const pointList = (points: Array<[number, number]>) => points.map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
/** A cut word: a body (0..100) with the tab on its right. */
const wordPath = (shape: number) => `M6 0 H100 V17 ${pointList(tabPoints(shape))} V56 H6 Q0 56 0 50 V6 Q0 0 6 0 Z`;
/** A synonym: a body (14..114) with the same shape cut out of its left side. */
const synonymPath = (shape: number) => `M14 0 H108 Q114 0 114 6 V50 Q114 56 108 56 H14 V39 ${pointList(tabPoints(shape).map(([x, y]) => [x - 86, y] as [number, number]).reverse())} L14 17 Z`;

/**
 * Station 2 · Vectorize × Attention · 星團引力.
 * The tokens cut at station 1 fall into the middle and explode into puzzle pieces: the tokens fly to the left
 * (each with a tab, 凸), their synonyms, the nearest words in the (illustrative) embedding space, to the right
 * (each with the matching notch, 凹). Colour is the vector: close meanings, close colours. The visitor drags a
 * token onto its synonym; similar enough, they snap together in the middle. Then, back in the sentence, every
 * token looks at every token at once under several heads (the second 人 reads as 被想念的人), and from the last
 * token the next token comes out as a probability over candidates, handed to station 3.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const gravity = state.gravity;
  const { phase, matched } = gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const tokens = scenario.inputTokens;
  const pairs = useMemo(() => synonymPairs(scenario), [scenario]);
  const leftOrder = useMemo(() => pairs.map((pair) => pair.tokenId), [pairs]);
  const rightOrder = useMemo(() => synonymOrder(scenario), [scenario]);
  const setup = useMemo(() => focusSetup(scenario), [scenario]);
  const hueOf = useMemo(() => {
    const map = new Map(tokens.map((token) => [token.id, tokenHue(scenario, token.id)]));
    return (id: string) => map.get(id) ?? 200;
  }, [scenario, tokens]);
  const pairOf = (id: string) => pairs.find((pair) => pair.tokenId === id)!;
  /** A synonym's colour: its token's hue, nudged by how far apart they are. */
  const synonymHue = (id: string) => (hueOf(id) + Math.round((1 - pairOf(id).similarity) * 25)) % 360;
  const text = (id: string) => tokenText(scenario, id);

  const fieldRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<Actions>(NO_ACTIONS);
  const lastInputRef = useRef(0);

  const [boom, setBoom] = useState(false);
  const [scattered, setScattered] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [miss, setMiss] = useState<Miss | null>(null);
  const [lastHit, setLastHit] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cursorW, setCursorW] = useState(0);
  const [cursorS, setCursorS] = useState(0);
  const [demo, setDemo] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const done = pairingDone(scenario, matched);
  const finished = phase === "predicted" && drawn;
  const openWords = leftOrder.filter((id) => !matched.includes(id));
  const openSynonyms = rightOrder.filter((id) => !matched.includes(id));
  const cursorWord = openWords.length ? openWords[cursorW % openWords.length] : null;
  const cursorSynonym = openSynonyms.length ? openSynonyms[cursorS % openSynonyms.length] : null;

  const fieldRect = () => fieldRef.current?.getBoundingClientRect() ?? null;
  const toField = (cx: number, cy: number): Point | null => {
    const rect = fieldRect();
    return rect && rect.width > 0 ? { x: ((cx - rect.left) / rect.width) * 100, y: ((cy - rect.top) / rect.height) * 100 } : null;
  };

  /** Where a piece is: being dragged, fitted in the middle, at home on its side, or still at the burst. */
  const piecePoint = (side: Side, id: string): Point => {
    if (drag && drag.side === side && drag.id === id) return drag.at;
    const slot = matched.indexOf(id);
    if (slot >= 0) return { x: CENTER_X, y: rowY(slot, pairs.length) };
    if (phase === "fall" || !scattered) return { x: CENTER_X, y: BURST_Y };
    return side === "w" ? { x: LEFT_X, y: rowY(leftOrder.indexOf(id), pairs.length) } : { x: RIGHT_X, y: rowY(rightOrder.indexOf(id), pairs.length) };
  };

  /* ---------- Fall and explode ---------- */

  useEffect(() => {
    if (!ready || phase !== "fall") return;
    const hit = window.setTimeout(() => { setBoom(true); playCrack(); }, reduced ? 150 : DROP_MS);
    const split = window.setTimeout(() => dispatch({ type: "GRAVITY_EXPLODED" }), reduced ? 350 : DROP_MS + BOOM_MS);
    return () => { window.clearTimeout(hit); window.clearTimeout(split); };
  }, [dispatch, phase, ready, reduced]);

  // The pieces fly out from the middle one frame after they appear there.
  useEffect(() => {
    if (phase !== "pair" || scattered) return;
    const timer = window.setTimeout(() => setScattered(true), 40);
    return () => window.clearTimeout(timer);
  }, [phase, scattered]);

  /* ---------- Fitting a word to a synonym ---------- */

  const tryMatch = (tokenId: string, synonymOf: string) => {
    if (!ready || phase !== "pair" || matched.includes(tokenId) || matched.includes(synonymOf)) return;
    const similarity = pairSimilarity(scenario, tokenId, synonymOf);
    if (similarity >= SNAP_SIMILARITY) {
      setMiss(null);
      setLastHit(tokenId);
      setMessage(null);
      playNote(matched.length + 2);
    } else {
      setMiss({ tokenId, synonymOf, similarity });
      setLastHit(null);
      playClank();
    }
    dispatch({ type: "GRAVITY_MATCH", scenario, tokenId, synonymOf });
  };

  useEffect(() => {
    if (!miss) return;
    const timer = window.setTimeout(() => setMiss(null), reduced ? 500 : MISS_MS);
    return () => window.clearTimeout(timer);
  }, [miss, reduced]);

  const pieceAt = (point: Point, sides: Side[], radius: number): { side: Side; id: string } | null => {
    const rect = fieldRect();
    const aspect = rect && rect.width > 0 ? rect.height / rect.width : 0.6;
    let best: { side: Side; id: string; d: number } | null = null;
    for (const side of sides) {
      for (const id of side === "w" ? openWords : openSynonyms) {
        if (drag && drag.side === side && drag.id === id) continue;
        const at = piecePoint(side, id);
        const d = Math.hypot(point.x - at.x, (point.y - at.y) * aspect);
        if (d < radius && (!best || d < best.d)) best = { side, id, d };
      }
    }
    return best ? { side: best.side, id: best.id } : null;
  };

  const grabAt = (point: Point) => {
    if (!ready || phase !== "pair") return;
    const piece = pieceAt(point, ["w", "s"], PICK_RADIUS);
    if (!piece) return;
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
    const target = pieceAt(current.at, [current.side === "w" ? "s" : "w"], DROP_RADIUS);
    if (!target) return;
    if (current.side === "w") tryMatch(current.id, target.id);
    else tryMatch(target.id, current.id);
  };

  /* ---------- The reveal ---------- */

  const pressButton = () => {
    if (!ready) return;
    if (phase === "pair") {
      if (!done) { setMessage(`還有 ${openWords.length} 個字沒找到同義詞。`); return; }
      dispatch({ type: "GRAVITY_ALL_QUERY", scenario });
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
    if (ready && phase === "pair") setDemo(true);
  };

  // The demo fits each open word to its synonym, then opens the reveal.
  useEffect(() => {
    if (!demo) return;
    const timer = window.setInterval(() => {
      if (done) {
        setDemo(false);
        actionsRef.current.pressButton();
        return;
      }
      const next = leftOrder.find((id) => !matched.includes(id));
      if (next) actionsRef.current.tryMatch(next, next);
    }, reduced ? 700 : DEMO_STEP_MS);
    return () => window.clearInterval(timer);
  }, [demo, done, leftOrder, matched, reduced]);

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

  useEffect(() => { actionsRef.current = { grabAt, dragTo, drop, pressButton, tryMatch, runDemo }; });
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

  // Keyboard: ↑ ↓ choose a word, ← → choose a synonym, Space fits them, Enter is the big button.
  const cursorRef = useRef({ word: cursorWord, synonym: cursorSynonym });
  useEffect(() => { cursorRef.current = { word: cursorWord, synonym: cursorSynonym }; }, [cursorSynonym, cursorWord]);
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
      const count = Math.max(1, pairs.length);
      if (event.key === "Enter") actionsRef.current.pressButton();
      else if (event.key === "ArrowUp") setCursorW((value) => (value - 1 + count) % count);
      else if (event.key === "ArrowDown") setCursorW((value) => (value + 1) % count);
      else if (event.key === "ArrowLeft") setCursorS((value) => (value - 1 + count) % count);
      else if (event.key === "ArrowRight") setCursorS((value) => (value + 1) % count);
      else if (event.key === " " && phaseRef.current === "pair") {
        const { word, synonym } = cursorRef.current;
        if (word && synonym) actionsRef.current.tryMatch(word, synonym);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [pairs.length, ready]);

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

  useVoiceLine(matched.length > 0, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(phase === "everyone", SYSTEM_LINES.vectorAttention);
  useVoiceLine(finished, [SYSTEM_LINES.vectorMerged]);
  const systemLine = finished ? SYSTEM_LINES.vectorMerged.text : matched.length > 0 && phase === "pair" ? SYSTEM_LINES.vectorFirstBeam.text : null;

  const buttonLabel = phase === "pair" || phase === "fall" ? "回到句子裡" : phase === "everyone" ? "預測下一個字" : "完成";
  const buttonOn = ready && ((phase === "pair" && done) || phase === "everyone");
  const prompt = phase === "pair" && done ? "全部拼好了。按下按鈕，回到句子裡" : null;
  const sim = (value: number) => value.toFixed(2);
  const hint = (() => {
    if (message) return message;
    if (phase === "fall") return boom ? "撞上了！字炸成了拼圖……" : "切好的字掉進星空……";
    if (phase === "pair") {
      if (miss) return `「${text(miss.tokenId)}」和「${pairOf(miss.synonymOf).synonym}」離得很遠（相似度 ${sim(miss.similarity)}），拼不起來。再找找看。`;
      if (lastHit && !done) return `「${text(lastHit)}」和「${pairOf(lastHit).synonym}」在向量空間裡靠得很近（相似度 ${sim(pairOf(lastHit).similarity)}），拼起來了！`;
      if (demo) return "示範中：把每個字拼到它的同義詞上。";
      if (done) return "每一組都是兩個靠得很近的點：意思近，數字就近。";
      return `把左邊的字拖到右邊意思相近的字上（形狀和顏色是提示）。拼好 ${matched.length} / ${pairs.length}。鍵盤：↑ ↓ 選字、← → 選同義詞、Space 拼。`;
    }
    if (phase === "everyone") return `同義詞只看字本身。回到句子裡，每個字都同時在看所有的字：第二個「${text(setup.targetId)}」看了「${text(focusTop())}」，讀成「${gravity.reading}」。好幾組注意力頭同時在算（例如一組偏結構、一組偏情緒），結果疊在一起；真實模型會重複幾十層。`;
    return drawn
      ? `從最後一個 token「${text(lastId)}」算出下一個字的機率，抽中了「${picked}」。它是答案的第一個字，帶去站 3。`
      : `從最後一個 token「${text(lastId)}」出發：模型算出的不是一個字，而是一整排候選字的機率……`;
  })();
  function focusTop() {
    return Object.entries(setup.model).sort((a, b) => b[1] - a[1])[0]?.[0] ?? setup.targetId;
  }

  const renderPiece = (side: Side, id: string) => {
    const pair = pairOf(id);
    const at = piecePoint(side, id);
    const fitted = matched.includes(id);
    const dragging = drag?.side === side && drag.id === id;
    const cursor = phase === "pair" && !fitted && (side === "w" ? cursorWord : cursorSynonym) === id;
    const missed = miss && (side === "w" ? miss.tokenId : miss.synonymOf) === id;
    const hue = side === "w" ? hueOf(id) : synonymHue(id);
    const label = side === "w" ? `${pair.text}（切出來的字）` : `${pair.synonym}（同義詞）`;
    return (
      <span
        key={`${side}-${id}`}
        role="img"
        className={`qk-piece is-${side === "w" ? "q" : "k"}${fitted ? " is-seated is-perfect" : ""}${dragging ? " is-dragging" : ""}${cursor ? " is-cursor" : ""}${missed ? " is-loose" : ""}${fitted && lastHit === id ? " is-new" : ""}`}
        style={{ left: `${at.x}%`, top: `${at.y}%`, ["--hue" as string]: hue, ["--piece" as string]: hsl(hue) }}
        aria-label={`${label}${fitted ? "，已拼好" : ""}`}
        data-transition-item="true"
        data-transition-id={`gravity-${side}-${id}`}
        data-transition-role="discarded"
        data-transition-source="dom"
      >
        <svg viewBox="0 0 114 56" aria-hidden="true"><path d={side === "w" ? wordPath(pair.shape) : synonymPath(pair.shape)} /></svg>
        <strong>{side === "w" ? pair.text : pair.synonym}</strong>
      </span>
    );
  };

  return (
    <div
      className="scene-shell gravity-shell"
      data-gravity-phase={phase}
      data-gravity-matched={matched.join(",")}
      data-gravity-tries={gravity.tries}
      data-gravity-reading={gravity.reading}
      data-gravity-picked={gravity.picked}
      data-gravity-done={finished}
    >
      <SceneHeading eyebrow="站 2 · VECTORIZE × ATTENTION 星團引力" title={inRow ? "回到句子裡，每個字都在看每個字。" : "把意思相近的字拼起來。"} />
      <MissionCard
        station="站 2 · 星團引力"
        task={<>左邊是剛切出來的字，右邊是它們的<b>同義詞</b>。把每個字拖到意思相近的字上，拼起來。</>}
        steps={[
          { text: "看切好的字掉進來、炸成拼圖", done: phase !== "fall" },
          { text: `把每個字拼到它的同義詞上（${matched.length} / ${pairs.length}）`, keys: ["拖曳", "↑ ↓", "← →", "Space"], done: done },
          { text: "按下按鈕，回到句子裡看注意力", keys: ["Enter"], done: inRow },
          { text: "看下一個字從候選機率裡被抽出來", done: finished },
        ]}
        learned="每個字在 AI 裡是一串數字（向量），也就是空間裡的一個點；意思越近，點靠得越近（顏色是示意）。回到句子裡，每個字還會同時看所有的字（注意力），意思跟著改變。AI 不懂意思，這些距離和注意力都來自它讀過的大量文字。"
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
            <p className="qk-side is-q" aria-hidden="true">切出來的字</p>
            <p className="qk-side is-k" aria-hidden="true">同義詞</p>
            {leftOrder.map((id) => renderPiece("w", id))}
            {rightOrder.map((id) => renderPiece("s", id))}
            {matched.map((id, slot) => (
              <span key={`sim-${id}`} className="qk-sim" style={{ top: `${rowY(slot, pairs.length)}%` }} aria-hidden="true">相似度 {sim(pairOf(id).similarity)}</span>
            ))}
            {miss && (
              <span className="qk-miss" role="status" style={{ left: `${piecePoint("s", miss.synonymOf).x}%`, top: `${piecePoint("s", miss.synonymOf).y}%` }}>✕ {sim(miss.similarity)}</span>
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
                {phase === "everyone" && id === setup.targetId && gravity.reading && <small className="focus-reading">讀成：{gravity.reading}</small>}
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
