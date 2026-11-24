import { useEffect, useMemo, useRef, useState } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, linksFrom, tokenText } from "../data/attention";
import type { ScenarioFixture, Vec3 } from "../data/scenarioTypes";
import { project } from "../data/vectorSpace";
import { playClank, playCrack } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

const SPIN_PER_TICK = 0.004;
const TICK_MS = 50;

function toScreen(position: Vec3, angle: number) {
  const point = project(position, angle);
  return { left: 50 + point.x * 42, top: 50 + point.y * 38, depth: point.depth, scale: point.scale };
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
 * Station 2 · Vectorize × Attention: the question's tokens burn into stars of a slowly turning cluster.
 * Grab one star (Query) and it pulls beams to the others (attention weight = beam width); the knob
 * switches attention heads; 塌縮 makes the strongest pulls spiral in and merge into one new star.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const { grabbedId, grabHistory, head, headTurns, mergedIds } = state.gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const heads = useMemo(() => attentionHeads(scenario), [scenario]);
  const positions = useMemo(() => starPositions(scenario), [scenario]);
  const tokens = scenario.inputTokens;
  const suggested = scenario.attention.keywordTokenIds;
  const collapsed = mergedIds.length > 0;
  const [angle, setAngle] = useState(-0.35);
  const [cursor, setCursor] = useState(() => Math.max(0, tokens.findIndex((token) => token.id === suggested[0])));
  const [mergeDone, setMergeDone] = useState(false);
  const [collapseMiss, setCollapseMiss] = useState(false);

  // The cluster turns slowly by itself once the station is live, and stops once the new star has formed.
  useEffect(() => {
    if (reduced || mergeDone || !ready) return;
    const timer = window.setInterval(() => setAngle((value) => value + SPIN_PER_TICK), TICK_MS);
    return () => window.clearInterval(timer);
  }, [mergeDone, ready, reduced]);

  // The collision: stars spiral in, hit, and a bigger, brighter star is left.
  useEffect(() => {
    if (!collapsed) return;
    const hit = window.setTimeout(() => playCrack(), reduced ? 100 : 1700);
    const timer = window.setTimeout(() => setMergeDone(true), reduced ? 300 : 2400);
    return () => { window.clearTimeout(hit); window.clearTimeout(timer); };
  }, [collapsed, reduced]);

  const focusId = grabbedId;
  const links = focusId ? linksFrom(scenario, focusId, head) : [];
  const weightOf = (id: string) => links.find((link) => link.tokenId === id)?.weight ?? 0;
  const strongest = links.reduce<(typeof links)[number] | null>((best, link) => (!best || link.weight > best.weight ? link : best), null);

  /** Where each star sits now: grabbed stars pull the others toward them, harder for a heavier weight. */
  const screen = (id: string) => {
    const base = positions[id];
    if (!focusId || id === focusId) return toScreen(base, angle);
    const pull = Math.min(0.55, weightOf(id) * 1.4);
    const target = positions[focusId];
    return toScreen([base[0] + (target[0] - base[0]) * pull, base[1] + (target[1] - base[1]) * pull, base[2] + (target[2] - base[2]) * pull], angle);
  };

  const grab = (index: number) => {
    if (!ready || collapsed) return;
    setCursor(index);
    setCollapseMiss(false);
    const id = tokens[index].id;
    if (grabbedId === id) dispatch({ type: "GRAVITY_RELEASE" });
    else { playClank(); dispatch({ type: "GRAVITY_GRAB", scenario, tokenId: id }); }
  };
  const turn = (delta: 1 | -1) => { if (ready && !collapsed) dispatch({ type: "GRAVITY_TURN_HEAD", scenario, delta }); };
  const collapse = () => {
    if (!ready || collapsed) return;
    if (!grabHistory.length) { setCollapseMiss(true); return; }
    dispatch({ type: "GRAVITY_COLLAPSE", scenario });
  };

  // Keyboard stands in for the hand camera (← → aim, Space grab / let go), the head knob (↑ ↓) and the 塌縮 button (Enter).
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (event) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, .presenter-panel")) return;
      // A button outside this station (e.g. the header) keeps its own keys; inside it, the keys still drive the cluster.
      if (element?.closest("button") && (!element.closest(".gravity-shell") || element.closest(".scene-controls"))) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        setCursor((value) => (value + (event.key === "ArrowLeft" ? -1 : 1) + tokens.length) % tokens.length);
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        if (!event.repeat) turn(event.key === "ArrowUp" ? 1 : -1);
      } else if (event.key === " ") {
        event.preventDefault();
        if (!event.repeat) grab(cursor);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat) collapse();
      }
    };
  });
  useEffect(() => {
    if (!ready) return;
    const handleKey = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [ready]);

  const focusPoint = focusId ? screen(focusId) : null;
  const mergedText = mergedIds.map((id) => tokenText(scenario, id));
  const headName = heads[head]?.name ?? "";
  useVoiceLine(grabHistory.length > 0, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(mergeDone, [SYSTEM_LINES.vectorMerged]);
  const systemLine = mergeDone ? "人看的是意思。模型看的是引力。" : grabHistory.length > 0 && !collapsed ? "它們靠得很近。原因：未知。" : null;
  const hint = mergeDone
    ? `「${mergedText.join("」「")}」撞成了一顆帶著上下文的新星。`
    : collapsed
      ? "拉得最緊的星開始互相繞行、加速……"
      : collapseMiss
        ? "先伸手抓住一顆星，塌縮才會發生。"
        : focusId && strongest
          ? `「${tokenText(scenario, focusId)}」在「${headName}」法則下，把「${strongest.text}」拉得最緊（${pct(strongest.weight)}）。轉動旋鈕換一組法則，或按下塌縮。`
          : grabHistory.length
            ? "放開了。再抓一顆星，光束會重新分配。"
            : "伸手抓住一顆星：點一下星星（或用 ← → 對準、Space 抓住）。";

  return (
    <div className="scene-shell gravity-shell" data-gravity-grabbed={grabbedId ?? ""} data-gravity-head={head} data-gravity-merged={mergedIds.join(",")} data-gravity-done={mergeDone}>
      <SceneHeading eyebrow="站 2 · VECTORIZE × ATTENTION 星團引力" title="每個字，都成了一顆星。" />
      <MissionCard
        station="站 2 · 星團引力"
        task={<>問題的每個 token 都燃燒成一顆星，依詞向量排成星團。<b>抓住一顆星，看它把誰拉向自己。</b></>}
        steps={[
          { text: "伸手抓住一顆星（Query）", keys: ["點星", "Space"], done: grabHistory.length > 0 },
          { text: "看光束：越粗越亮，引力（注意力權重）越強", done: grabHistory.length > 0 },
          { text: "轉動注意力頭旋鈕，換一組宇宙法則", keys: ["↑", "↓"], done: headTurns > 0 },
          { text: "按下塌縮，拉得最緊的星撞成一顆新星", keys: ["Enter"], done: mergeDone },
        ]}
        learned="對模型來說，意思是空間中的距離；它再依前後文算出字與字之間的引力，把相關的字融合成帶有上下文的新表示。這些關係都是算出來的。"
        showLearned={mergeDone}
      />

      <div className={`gravity-field${focusId ? " is-warped" : ""}${collapsed ? " is-collapsing" : ""}${mergeDone ? " is-merged" : ""}`} data-entry-target="true" data-entry-order="1">
        {focusPoint && !collapsed && <div className="gravity-well" style={{ left: `${focusPoint.left}%`, top: `${focusPoint.top}%` }} aria-hidden="true" />}
        <svg className="gravity-beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {focusPoint && !collapsed && links.map((link) => {
            const to = screen(link.tokenId);
            return (
              <line
                key={`${focusId}-${link.tokenId}-${head}`}
                className={link.tokenId === strongest?.tokenId ? "is-strongest" : ""}
                x1={focusPoint.left} y1={focusPoint.top} x2={to.left} y2={to.top}
                style={{ strokeWidth: 0.6 + link.weight * 22, opacity: Math.min(1, 0.18 + link.weight * 2.4) }}
              />
            );
          })}
        </svg>
        {scenario.vectorSpace.words.map((word) => {
          const point = toScreen(word.position, angle);
          return (
            <span key={word.text} className="ref-star" style={{ left: `${point.left}%`, top: `${point.top}%`, opacity: Math.max(0.06, Math.min(0.32, 0.18 + point.depth * 0.05)), fontSize: `${11 * point.scale}px` }}>{word.text}</span>
          );
        })}
        {tokens.map((token, index) => {
          const point = screen(token.id);
          const weight = weightOf(token.id);
          const isGrabbed = token.id === grabbedId;
          const isMerged = mergedIds.includes(token.id);
          const spiral = isMerged ? mergedIds.indexOf(token.id) : -1;
          return (
            <button
              type="button"
              key={token.id}
              className={`star${isGrabbed ? " is-grabbed" : ""}${index === cursor ? " is-cursor" : ""}${suggested.includes(token.id) && !grabHistory.length ? " is-suggested" : ""}${isMerged ? " is-merging" : ""}${collapsed && !isMerged ? " is-faded" : ""}`}
              style={{
                left: `${point.left}%`,
                top: `${point.top}%`,
                zIndex: Math.round(80 + point.depth * 10),
                ["--glow" as string]: (focusId && !isGrabbed ? 0.25 + weight * 3 : 1).toFixed(2),
                ["--spiral" as string]: spiral,
              }}
              aria-label={`${token.text.trim()}，編號 ${token.tokenId}${isGrabbed ? "（抓住了）" : ""}${focusId && !isGrabbed ? `，引力 ${pct(weight)}` : ""}`}
              aria-pressed={isGrabbed}
              disabled={!ready || collapsed}
              data-transition-item="true"
              data-transition-id={`gravity-${token.id}`}
              data-transition-role={isMerged ? "retained" : "discarded"}
              data-transition-source="dom"
              onClick={() => grab(index)}
            >
              <i aria-hidden="true" />
              <strong>{token.text.trim()}</strong>
              {focusId && !isGrabbed && !collapsed ? <small>{pct(weight)}</small> : <small>#{token.tokenId}</small>}
            </button>
          );
        })}
        {collapsed && (
          <div className={`new-star${mergeDone ? " is-born" : ""}`} aria-live="polite" data-transition-item="true" data-transition-id="gravity-new-star" data-transition-role="retained" data-transition-source="dom">
            <span className="shockwave" aria-hidden="true" />
            <i aria-hidden="true" />
            {mergeDone && <strong>{mergedText.join(" · ")}</strong>}
            {mergeDone && <small>帶著上下文的新語意節點</small>}
          </div>
        )}
      </div>

      <div className="gravity-console" data-entry-target="true" data-entry-order="3">
        {systemLine && <p className="system-line" role="status"><span>系統</span>{systemLine}</p>}
        <p className={`interaction-hint${collapseMiss ? " is-miss" : ""}`}>{hint}</p>
        <div className="gravity-controls">
          <div className="head-knob" role="group" aria-label="注意力頭旋鈕">
            <button type="button" className="dial-step" aria-label="旋鈕往回轉" disabled={!ready || collapsed} onClick={() => turn(-1)}>◀</button>
            <span className="knob-face" style={{ ["--turn" as string]: `${(head / heads.length) * 360}deg` }} aria-live="polite">
              <i aria-hidden="true" />
              <b>注意力頭 {head + 1}</b>
              <small>法則：{headName}（示意）</small>
            </span>
            <button type="button" className="dial-step" aria-label="旋鈕往前轉" disabled={!ready || collapsed} onClick={() => turn(1)}>▶</button>
          </div>
          <button type="button" className="collapse-button" disabled={!ready || collapsed} onClick={collapse}>塌縮</button>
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
