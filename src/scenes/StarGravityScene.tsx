import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { roundsDone } from "../app/experienceReducer";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, tokenText } from "../data/attention";
import {
  blendHue, focusSetup, IDLE_DEMO_MS, lightsFor, nextCandidates, parallelPulls, ringWords, ROUND_GLOW_MS, ROUND_INTRO_MS, roundTokens, tokenHue,
} from "../data/starGravity";
import { playClank, playCrack, playNote } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

/**
 * Any other input (a Kinect hand tracker with fist detection, say) can drive this station by dispatching
 * `window.dispatchEvent(new CustomEvent(HAND_EVENT, { detail: { phase, x, y } }))` in screen (client) pixels:
 * "grab" = the hand hits the pad there (a lit ring segment scores). After the rounds, "grab" presses the big button.
 */
export const HAND_EVENT = "before-the-answer:hand";
export interface HandDetail { phase: "grab" | "move" | "open"; x: number; y: number }

interface Point { x: number; y: number }
type Stage = "intro" | "glow";
interface Flash { word: string; ok: boolean; id: number }

interface Actions {
  hitWord: (word: string) => void;
  hitAt: (clientX: number, clientY: number) => void;
  pressButton: () => void;
  runDemo: () => void;
}
const NO_ACTIONS: Actions = { hitWord: () => {}, hitAt: () => {}, pressButton: () => {}, runDemo: () => {} };

/** The pad, in its own SVG units: centre 0,0. */
const OUTER = 96;
const INNER = 58;
const CORE = 46;
const GAP_DEG = 2.2;
const ROW_Y = 16;
const DROP_MS = 1300;
const DEMO_HIT_MS = 650;
const EVERYONE_MS = 7500;
const DRAW_MS = 1800;
const HEAD_HUES = [190, 40, 320];

const pct = (value: number) => `${Math.round(value * 100)}%`;
const hsl = (hue: number | null, light = 66) => (hue === null ? "rgb(233, 238, 244)" : `hsl(${hue} 88% ${light}%)`);
const polar = (deg: number, r: number) => { const a = (deg * Math.PI) / 180; return [Math.cos(a) * r, Math.sin(a) * r]; };
/** An annular sector, clockwise from `from` to `to` degrees (0° = right, -90° = top). */
function sector(from: number, to: number) {
  const [ax, ay] = polar(from, OUTER);
  const [bx, by] = polar(to, OUTER);
  const [cx, cy] = polar(to, INNER);
  const [dx, dy] = polar(from, INNER);
  const large = to - from > 180 ? 1 : 0;
  return `M${ax.toFixed(2)} ${ay.toFixed(2)} A${OUTER} ${OUTER} 0 ${large} 1 ${bx.toFixed(2)} ${by.toFixed(2)} L${cx.toFixed(2)} ${cy.toFixed(2)} A${INNER} ${INNER} 0 ${large} 0 ${dx.toFixed(2)} ${dy.toFixed(2)} Z`;
}

/**
 * Station 2 · Vectorize × Attention · 星團引力: a glowing round pad.
 * The tokens cut at station 1 drop into the middle of the pad one at a time. For each, the outer-ring segments
 * holding the answer words it pushes toward light up (brighter = a bigger push; illustrative), and the visitor
 * hits them before they fade. The two 人 light different segments: same word, different context, which is what
 * attention adds. Then every token lights up at once under several heads, and from the last token the next token
 * comes out as a probability over candidates, handed to station 3.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const gravity = state.gravity;
  const { phase, round, hits } = gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const tokens = scenario.inputTokens;
  const ring = useMemo(() => ringWords(scenario), [scenario]);
  const rounds = useMemo(() => roundTokens(scenario), [scenario]);
  const setup = useMemo(() => focusSetup(scenario), [scenario]);
  const hueOf = useMemo(() => {
    const map = new Map(tokens.map((token) => [token.id, tokenHue(scenario, token.id)]));
    return (id: string) => map.get(id) ?? 200;
  }, [scenario, tokens]);
  const text = (id: string) => tokenText(scenario, id);

  const padRef = useRef<SVGSVGElement>(null);
  const actionsRef = useRef<Actions>(NO_ACTIONS);
  const lastInputRef = useRef(0);
  const flashId = useRef(0);

  /** The round whose ring is lit (its intro is over). */
  const [glowRound, setGlowRound] = useState(-1);
  const [flashes, setFlashes] = useState<Flash[]>([]);
  const [demo, setDemo] = useState(false);
  const [drawn, setDrawn] = useState(false);
  /** The ring segment under a sensor hand (Kinect / Leap), outlined so the visitor sees what a fist would hit. */
  const [aim, setAim] = useState<string | null>(null);

  const done = roundsDone(scenario, round);
  const stage: Stage = glowRound === round ? "glow" : "intro";
  const finished = phase === "predicted" && drawn;
  const current = phase === "pulse" && !done ? rounds[round] : null;
  const lights = useMemo(() => (current ? lightsFor(scenario, current) : []), [current, scenario]);
  const glowing = phase === "pulse" && stage === "glow" && current !== null;
  const hitHere = (word: string) => current !== null && hits.includes(`${current}:${word}`);

  /* ---------- Fall, then one round per token ---------- */

  useEffect(() => {
    if (!ready || phase !== "fall") return;
    const hit = window.setTimeout(() => playCrack(), reduced ? 100 : DROP_MS - 200);
    const land = window.setTimeout(() => dispatch({ type: "GRAVITY_EXPLODED" }), reduced ? 300 : DROP_MS);
    return () => { window.clearTimeout(hit); window.clearTimeout(land); };
  }, [dispatch, phase, ready, reduced]);

  useEffect(() => {
    if (!ready || phase !== "pulse" || done) return;
    const glow = window.setTimeout(() => setGlowRound(round), reduced ? 150 : ROUND_INTRO_MS);
    const next = window.setTimeout(() => dispatch({ type: "GRAVITY_NEXT_ROUND", scenario }), reduced ? 1200 : ROUND_INTRO_MS + ROUND_GLOW_MS);
    return () => { window.clearTimeout(glow); window.clearTimeout(next); };
  }, [dispatch, done, phase, ready, reduced, round, scenario]);

  /* ---------- Hitting the ring ---------- */

  const hitWord = (word: string) => {
    if (!ready || !glowing || !current || hitHere(word)) return;
    const ok = lights.some((light) => light.word === word);
    if (ok) playNote(2 + (hits.length % 5)); else playClank();
    flashId.current += 1;
    const flash = { word, ok, id: flashId.current };
    setFlashes((list) => [...list.slice(-6), flash]);
    window.setTimeout(() => setFlashes((list) => list.filter((item) => item.id !== flash.id)), 450);
    dispatch({ type: "GRAVITY_HIT", scenario, word });
  };

  /** Which ring segment is under a screen point, if any. */
  const wordAt = (clientX: number, clientY: number): string | null => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || ring.length === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * 200 - 100;
    const y = ((clientY - rect.top) / rect.height) * 200 - 100;
    const r = Math.hypot(x, y);
    if (r < INNER - 6 || r > OUTER + 10) return null;
    const deg = ((Math.atan2(y, x) * 180) / Math.PI + 90 + 360) % 360;
    return ring[Math.floor(deg / (360 / ring.length)) % ring.length];
  };
  const hitAt = (clientX: number, clientY: number) => {
    const word = wordAt(clientX, clientY);
    if (word) hitWord(word);
  };

  /* ---------- The reveal ---------- */

  const pressButton = () => {
    if (!ready) return;
    if (phase === "pulse") {
      if (done) dispatch({ type: "GRAVITY_ALL_QUERY", scenario });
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
    if (ready && phase === "pulse") setDemo(true);
  };

  // The demo hits each lit segment, brightest first; after the last round it opens the reveal.
  useEffect(() => {
    if (!demo) return;
    const timer = window.setInterval(() => {
      if (done) {
        setDemo(false);
        actionsRef.current.pressButton();
        return;
      }
      if (!glowing || !current) return;
      const next = lights.find((light) => !hits.includes(`${current}:${light.word}`));
      if (next) actionsRef.current.hitWord(next.word);
    }, reduced ? 250 : DEMO_HIT_MS);
    return () => window.clearInterval(timer);
  }, [current, demo, done, glowing, hits, lights, reduced]);

  useEffect(() => {
    if (!ready || phase !== "pulse") return;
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

  useEffect(() => { actionsRef.current = { hitWord, hitAt, pressButton, runDemo }; });
  const wordAtRef = useRef(wordAt);
  useEffect(() => { wordAtRef.current = wordAt; });
  const touchedRef = useRef(touched);
  useEffect(() => { touchedRef.current = touched; });
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  const lightsRef = useRef(lights);
  useEffect(() => { lightsRef.current = lights; }, [lights]);
  const roundsDoneRef = useRef(done);
  useEffect(() => { roundsDoneRef.current = done; }, [done]);
  const hitsRef = useRef(hits);
  useEffect(() => { hitsRef.current = hits; }, [hits]);
  const currentRef = useRef(current);
  useEffect(() => { currentRef.current = current; }, [current]);

  // Kinect-style hand events: a fist (grab) hits the pad where the hand is.
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<HandDetail>).detail;
      if (!detail) return;
      if (detail.phase === "move") {
        const word = phaseRef.current === "pulse" ? wordAtRef.current(detail.x, detail.y) : null;
        setAim((previous) => (previous === word ? previous : word));
        return;
      }
      if (detail.phase !== "grab") return;
      touchedRef.current();
      if (phaseRef.current === "pulse") actionsRef.current.hitAt(detail.x, detail.y);
      if (phaseRef.current !== "pulse" || roundsDoneRef.current) actionsRef.current.pressButton();
    };
    window.addEventListener(HAND_EVENT, handle);
    return () => window.removeEventListener(HAND_EVENT, handle);
  }, []);

  // Keyboard: 1–9 hit the ring segments clockwise from the top, Space hits the brightest lit one, Enter is the big button.
  useEffect(() => {
    if (!ready) return;
    const down = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, .presenter-panel")) return;
      if (element?.closest("button") && (!element.closest(".gravity-shell") || element.closest(".scene-controls"))) return;
      const digit = /^[1-9]$/u.test(event.key) ? Number(event.key) - 1 : -1;
      if (event.key !== " " && event.key !== "Enter" && digit < 0) return;
      event.preventDefault();
      if (event.repeat) return;
      touchedRef.current();
      if (event.key === "Enter") actionsRef.current.pressButton();
      else if (digit >= 0) { if (ring[digit]) actionsRef.current.hitWord(ring[digit]); }
      else {
        const open = lightsRef.current.find((light) => !hitsRef.current.includes(`${currentRef.current}:${light.word}`));
        if (open) actionsRef.current.hitWord(open.word);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [ready, ring]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    touched();
    hitAt(event.clientX, event.clientY);
  };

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

  useVoiceLine(hits.length > 0, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(phase === "everyone", SYSTEM_LINES.vectorAttention);
  useVoiceLine(finished, [SYSTEM_LINES.vectorMerged]);
  const systemLine = finished ? SYSTEM_LINES.vectorMerged.text : hits.length > 0 && phase === "pulse" ? SYSTEM_LINES.vectorFirstBeam.text : null;

  /** The earlier token with the same text, if this round's token repeats one (the second 人). */
  const repeatOf = current ? rounds.slice(0, round).find((id) => text(id) === text(current) && id !== current) ?? null : null;
  const playedRounds = rounds.slice(0, Math.min(round, rounds.length));
  const litTotal = rounds.reduce((sum, id) => sum + lightsFor(scenario, id).length, 0);

  const buttonLabel = phase === "pulse" || phase === "fall" ? "全部一起亮" : phase === "everyone" ? "預測下一個字" : "完成";
  const buttonOn = ready && ((phase === "pulse" && done) || phase === "everyone");
  const prompt = phase === "pulse" && done ? "每個字都輪過了。按下按鈕，看全部一起亮" : null;
  const hint = (() => {
    if (phase === "fall") return "切好的字掉進圓盤……";
    if (phase === "pulse") {
      if (done) return `拍中 ${hits.length} / ${litTotal} 個發光的字。`;
      if (demo) return "示範中：拍下發光的字。";
      if (repeatOf && current) return `又是「${text(current)}」，但這次亮的不一樣：它看過前面的字（例如「${text(Object.entries(setup.model).sort((a, b) => b[1] - a[1])[0]?.[0] ?? current)}」），帶的資訊變了。這就是注意力。`;
      if (current && stage === "intro") return `第 ${round + 1} 個字：「${text(current)}」……`;
      if (current) return `「${text(current)}」看完整句話，把答案推向發光的字。亮的時候拍下去（滑鼠點、數字鍵 1–${ring.length}，或 Space）。拍中 ${hits.length} / ${litTotal}。`;
    }
    if (phase === "everyone") return `其實所有的字是同時在算的：每個字都在看所有的字（注意力），好幾組注意力頭同時算再疊加（例如一組偏結構、一組偏情緒）；第二個「${text(setup.targetId)}」讀成「${gravity.reading}」。真實模型會重複幾十層。`;
    return drawn
      ? `從最後一個 token「${text(lastId)}」算出下一個字的機率，抽中了「${picked}」。它是答案的第一個字，帶去站 3。`
      : `從最後一個 token「${text(lastId)}」出發：模型算出的不是一個字，而是一整排候選字的機率……`;
  })();

  const step = 360 / Math.max(1, ring.length);
  const coreHue = current ? hueOf(current) : null;

  return (
    <div
      className="scene-shell gravity-shell"
      data-gravity-phase={phase}
      data-gravity-round={round}
      data-gravity-stage={stage}
      data-gravity-hits={hits.join(",")}
      data-gravity-misses={gravity.misses}
      data-gravity-reading={gravity.reading}
      data-gravity-picked={gravity.picked}
      data-gravity-done={finished}
    >
      <SceneHeading eyebrow="站 2 · VECTORIZE × ATTENTION 星團引力" title={inRow ? "其實，所有的字是同時亮的。" : "拍下發光的字。"} />
      <MissionCard
        station="站 2 · 星團引力"
        task={<>切好的字一個一個掉進圓盤中間。外圈是<b>答案裡的字</b>：亮起來的，就是這個字把答案推過去的方向。亮的時候拍下去。</>}
        steps={[
          { text: "看切好的字掉進圓盤", done: phase !== "fall" },
          { text: `每個字輪一次，拍下外圈發光的字（${Math.min(round, rounds.length)} / ${rounds.length}）`, keys: ["點擊", "1–9", "Space"], done: done || inRow },
          { text: "按下按鈕，看全部一起亮", keys: ["Enter"], done: inRow },
          { text: "看下一個字從候選機率裡被抽出來", done: finished },
        ]}
        learned="每個字在 AI 裡是一串數字（向量）。它會看句子裡所有的字（注意力），把看到的混進自己，再把答案推向某些字；同一個字放在不同位置，推的方向就不同（圖中的亮度是示意）。所有的字是同時算的。AI 不懂意思，這些都來自它讀過的大量文字。"
        showLearned={finished}
      />

      <div className={`gravity-field pulse-field is-${phase}`} data-entry-target="true" data-entry-order="1">
        {phase === "fall" && (
          <div className="fall-row" aria-label="切好的字">
            {tokens.map((token, index) => (
              <span key={token.id} className="fall-token" style={{ ["--i" as string]: index, ["--piece" as string]: hsl(hueOf(token.id)) }}>{token.text.trim()}</span>
            ))}
          </div>
        )}

        {phase === "pulse" && (
          <>
            <svg ref={padRef} className={`pulse-pad is-${stage}`} viewBox="-100 -100 200 200" role="group" aria-label="發光圓盤" onPointerDown={onPointerDown}>
              <circle className="pulse-rim" r={OUTER + 3} />
              {ring.map((word, index) => {
                const from = -90 + index * step + GAP_DEG / 2;
                const to = -90 + (index + 1) * step - GAP_DEG / 2;
                const light = glowing ? lights.find((item) => item.word === word) : undefined;
                const hit = hitHere(word);
                const flash = flashes.find((item) => item.word === word);
                const [tx, ty] = polar(-90 + (index + 0.5) * step, (OUTER + INNER) / 2);
                return (
                  <g
                    key={word}
                    role="button"
                    aria-label={`外圈 ${index + 1}：${word}${light ? (hit ? "（發光，已拍中）" : "（發光）") : ""}`}
                    className={`pulse-seg${light ? " is-lit" : ""}${aim === word ? " is-aim" : ""}${hit ? " is-hit" : ""}${flash ? (flash.ok ? " is-flash" : " is-wrong") : ""}`}
                    style={{ ["--seg" as string]: hsl(coreHue), ["--weight" as string]: light?.weight ?? 0 }}
                  >
                    <path d={sector(from, to)} />
                    <text x={tx} y={ty}>{word}</text>
                    <text className="pulse-key" x={polar(-90 + (index + 0.5) * step, OUTER - 7)[0]} y={polar(-90 + (index + 0.5) * step, OUTER - 7)[1]}>{index + 1}</text>
                  </g>
                );
              })}
              <circle className="pulse-core" r={CORE} style={{ ["--seg" as string]: hsl(coreHue) }} />
              {glowing && <circle key={`timer-${round}`} className="pulse-timer" r={CORE + 5} style={{ ["--seg" as string]: hsl(coreHue), animationDuration: `${reduced ? 1050 : ROUND_GLOW_MS}ms` }} />}
              {current && <text key={`token-${round}`} className="pulse-token" y={0} style={{ fill: hsl(coreHue) }}>{text(current)}</text>}
              {current && <text className="pulse-count" y={30}>{round + 1} / {rounds.length}</text>}
              {done && <text className="pulse-token is-done" y={4}>✓</text>}
            </svg>
            {playedRounds.length > 0 && (
              <ol className="pulse-log" aria-label="每個字亮了哪些字">
                {playedRounds.map((id) => (
                  <li key={id} style={{ ["--seg" as string]: hsl(hueOf(id)) }}>
                    <b>{text(id)}</b>
                    <span>→</span>
                    {lightsFor(scenario, id).map((light) => (
                      <em key={light.word} className={hits.includes(`${id}:${light.word}`) ? "is-hit" : ""}>{light.word}</em>
                    ))}
                  </li>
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
