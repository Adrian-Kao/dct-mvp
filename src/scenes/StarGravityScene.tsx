import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { attentionHeads, tokenText } from "../data/attention";
import type { MagnetNeighbor } from "../data/scenarioTypes";
import { project } from "../data/vectorSpace";
import {
  blendHue, emptyEnergy, focusSetup, hash01, IDLE_DEMO_MS, magnetParticles, magnetStars, MIN_SPENT, modelEnergy, nextCandidates, orbitRadius, parallelPulls, pour, POUR_PER_SECOND,
  pullBack, pullOf, pullRate, readEnergy, shares, similarity, spent, starHue, VISIT_HOLD_MS, visitsNeeded, type Energy,
} from "../data/starGravity";
import { playClank, playCrack, playNote } from "../input/sliceSounds";
import { useVoiceLine } from "../audio/useVoiceLine";
import { SYSTEM_LINES } from "../data/stationCards";

/**
 * Any other input (a Kinect hand tracker with fist detection, say) can drive this station by dispatching
 * `window.dispatchEvent(new CustomEvent(HAND_EVENT, { detail: { phase, x, y } }))` in screen (client) pixels.
 * 磁星: "grab" = fist closes (hold the magnet), "move" = the magnet follows the hand, "open" = let go.
 * 注意力: "move" = the hand points at a star and pours energy into it (pointing at the centre star pulls
 * energy back), "grab" = make a fist to 注入 (and, after that, to move on).
 */
export const HAND_EVENT = "before-the-answer:hand";
export interface HandDetail { phase: "grab" | "move" | "open"; x: number; y: number }

interface Point { x: number; y: number }

interface Actions {
  setHold: (on: boolean, at?: Point) => void;
  turnMagnet: (delta: 1 | -1) => void;
  pressButton: () => void;
  inject: (byDemo?: boolean) => void;
  runDemo: () => void;
  setPour: (target: string | null) => void;
  starAt: (point: Point) => string | null;
}
const NO_ACTIONS: Actions = { setHold: () => {}, turnMagnet: () => {}, pressButton: () => {}, inject: () => {}, runDemo: () => {}, setPour: () => {}, starAt: () => null };

const VIEW_ANGLE = -0.35;
const CENTER: Point = { x: 50, y: 50 };
/** Attention layout: the question as a row of stars, the target star below the middle. */
const ROW_Y = 16;
const TARGET: Point = { x: 50, y: 64 };
/** How close (in % of the field width) the pointer must be to a star to pour into it. */
const HIT_RADIUS = 6.5;
const DEMO_TURN_MS = 2600;
const FLOW_MS = 1600;
const COMPARE_MS = 6500;
const EVERYONE_MS = 6500;
const DRAW_MS = 1800;
/** Colours of the attention heads drawn in parallel in the all-stars pass. */
const HEAD_HUES = [190, 40, 320];

const pct = (value: number) => `${Math.round(value * 100)}%`;
const hsl = (hue: number | null, light = 66) => (hue === null ? "rgb(233, 238, 244)" : `hsl(${hue} 92% ${light}%)`);

/** Galaxies keep the left-to-right order of their (illustrative) positions, spread so their words never collide. */
function galaxyLayout(ids: string[], positions: Record<string, [number, number, number]>): Record<string, Point> {
  const order = [...ids].sort((a, b) => project(positions[a], VIEW_ANGLE).x - project(positions[b], VIEW_ANGLE).x);
  return Object.fromEntries(order.map((id, index) => [id, { x: 13 + (index * 74) / Math.max(1, order.length - 1), y: index % 2 ? 66 : 34 }]));
}

/**
 * Station 2 · Vectorize × Attention · 星團引力.
 * Part 1 · 磁星: one token of the question is a magnet star. Hold it and similar words are pulled in, faster and
 * tighter the more similar; unrelated words are pushed away. The knob switches to the next token. After three
 * tokens, 拉遠 shows every token's galaxy: fixed positions, whatever sentence the word is in.
 * Part 2 · 注意力: the question is a row of stars and one of them (人) has a question mark. The visitor has 100% of
 * energy and pours it into the other stars; the centre star changes colour and reads differently as it goes.
 * 注入 sends each star's light into the target by its share: the target takes on their colours and brightens (a
 * weighted mix of their information), but every star stays where it is. The model's own weights are laid over.
 * Then the truth: every star does this at the same moment, with several heads in parallel; and from the last
 * token, the next token comes out as a probability over candidates. One is drawn and goes to station 3.
 */
export function StarGravityScene() {
  const { state, dispatch, scenario } = useExperience();
  const gravity = state.gravity;
  const { phase } = gravity;
  const ready = state.scenePhase === "ready" && state.scene === "vector";
  const reduced = state.settings.reducedMotion;
  const stars = useMemo(() => magnetStars(scenario), [scenario]);
  const particles = useMemo(() => magnetParticles(scenario), [scenario]);
  const setup = useMemo(() => focusSetup(scenario), [scenario]);
  const needed = visitsNeeded(scenario);
  const tokens = scenario.inputTokens;
  const star = stars[gravity.magnet % stars.length];
  const starText = tokenText(scenario, star.tokenId);
  const targetText = tokenText(scenario, setup.targetId);
  const hueOf = useMemo(() => {
    const map = new Map(tokens.map((token, index) => [token.id, starHue(index, tokens.length)]));
    return (id: string) => map.get(id) ?? 200;
  }, [tokens]);

  const fieldRef = useRef<HTMLDivElement>(null);
  /** The latest handlers, for timers, animation frames and window listeners. Filled after every render. */
  const actionsRef = useRef<Actions>(NO_ACTIONS);
  const particleRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const positionsRef = useRef<Point[]>([]);
  const lastInputRef = useRef(0);

  // 磁星
  const [holding, setHolding] = useState(false);
  const [magnetPos, setMagnetPos] = useState<Point>(CENTER);
  const holdingRef = useRef(false);
  const magnetPosRef = useRef<Point>(CENTER);
  const holdStartRef = useRef(0);
  const [captured, setCaptured] = useState<MagnetNeighbor[]>([]);
  const [everCaptured, setEverCaptured] = useState(false);
  const [notes, setNotes] = useState<Array<{ text: string; note: string }>>([]);

  // 注意力
  const [energy, setEnergy] = useState<Energy>(() => emptyEnergy(setup));
  const energyRef = useRef(energy);
  const pouringRef = useRef<string | null>(null);
  const [pouring, setPouring] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const cursorRef = useRef(cursor);
  const [message, setMessage] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const demoRef = useRef(false);
  const [boom, setBoom] = useState(false);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => { energyRef.current = energy; }, [energy]);
  useEffect(() => { demoRef.current = demo; }, [demo]);
  useEffect(() => { cursorRef.current = cursor; }, [cursor]);

  const fieldRect = () => fieldRef.current?.getBoundingClientRect() ?? null;
  const toField = (cx: number, cy: number): Point | null => {
    const rect = fieldRect();
    return rect && rect.width > 0 ? { x: ((cx - rect.left) / rect.width) * 100, y: ((cy - rect.top) / rect.height) * 100 } : null;
  };

  const rowIds = tokens.map((token) => token.id);
  const rowPoint = (id: string): Point => {
    const index = rowIds.indexOf(id);
    return { x: 10 + (index * 80) / Math.max(1, rowIds.length - 1), y: ROW_Y };
  };

  /* ---------- Part 1 · 磁星 ---------- */

  const setHold = (on: boolean, at?: Point) => {
    if (on && at) { magnetPosRef.current = at; setMagnetPos(at); }
    if (holdingRef.current === on) return;
    holdingRef.current = on;
    setHolding(on);
    holdStartRef.current = performance.now();
    if (on) playClank();
  };

  const turnMagnet = (delta: 1 | -1) => {
    if (!ready || phase !== "magnet") return;
    dispatch({ type: "GRAVITY_MAGNET_TURN", scenario, delta });
    holdStartRef.current = performance.now();
  };

  const zoomOut = () => {
    if (!ready || phase !== "magnet") return;
    if (gravity.visited.length < needed) {
      setMessage(`再換 ${needed - gravity.visited.length} 個字當磁星，才能拉遠。`);
      return;
    }
    setHold(false);
    dispatch({ type: "GRAVITY_ZOOM_OUT", scenario });
  };

  // Every word starts at its home spot when the station (or the scenario) starts.
  useEffect(() => {
    positionsRef.current = particles.map((particle) => ({ x: particle.homeX, y: particle.homeY }));
  }, [particles]);

  // The magnet's physics, written straight to the DOM so 40+ words move at 60 fps without re-rendering React.
  useEffect(() => {
    if (phase !== "magnet") return;
    let frame = 0;
    let last = performance.now();
    let capturedKey = "";
    let visitSent = false;
    const tick = (stamp: number) => {
      const dt = Math.min(0.05, Math.max(0, (stamp - last) / 1000));
      last = stamp;
      const rect = fieldRef.current?.getBoundingClientRect();
      const aspect = rect && rect.width > 0 ? rect.height / rect.width : 0.6;
      const magnet = magnetPosRef.current;
      const on = holdingRef.current;
      const caught: MagnetNeighbor[] = [];
      particles.forEach((particle, index) => {
        const element = particleRefs.current[index];
        const position = positionsRef.current[index] ?? { x: particle.homeX, y: particle.homeY };
        const value = similarity(star, particle.text);
        const kind = pullOf(value);
        let target: Point = { x: particle.homeX + Math.sin(stamp / 1700 + particle.angle) * 1.2, y: particle.homeY + Math.cos(stamp / 2100 + particle.angle) * 1.2 };
        let rate = 1.1;
        if (on) {
          rate = reduced ? 30 : pullRate(value);
          if (kind === "pulled") {
            const slot = star.neighbors.findIndex((neighbor) => neighbor.text === particle.text);
            const spread = slot >= 0 ? (slot / star.neighbors.length) * Math.PI * 2 + (slot % 2) * 0.35 : particle.angle;
            const angle = spread + (stamp / 1000) * 0.12;
            const radius = orbitRadius(value);
            target = { x: magnet.x + Math.cos(angle) * radius * aspect, y: magnet.y + Math.sin(angle) * radius };
          } else if (kind === "pushed") {
            const dx = (particle.homeX - magnet.x) / aspect;
            const dy = particle.homeY - magnet.y;
            const distance = Math.hypot(dx, dy) || 1;
            const keep = 46 + (1 - value) * 6;
            if (distance < keep) target = { x: magnet.x + (dx / distance) * keep * aspect, y: magnet.y + (dy / distance) * keep };
          } else {
            target = { x: target.x + (magnet.x - target.x) * 0.22, y: target.y + (magnet.y - target.y) * 0.22 };
          }
        }
        const follow = 1 - Math.exp(-rate * dt);
        position.x = Math.max(2, Math.min(98, position.x + (target.x - position.x) * follow));
        position.y = Math.max(3, Math.min(97, position.y + (target.y - position.y) * follow));
        positionsRef.current[index] = position;
        const close = on && kind === "pulled" && Math.hypot((target.x - position.x) / aspect, target.y - position.y) < 6;
        if (close) caught.push({ text: particle.text, similarity: value, note: star.neighbors.find((neighbor) => neighbor.text === particle.text)?.note });
        if (element) {
          element.style.left = `${position.x}%`;
          element.style.top = `${position.y}%`;
          element.dataset.pull = on ? kind : "idle";
          element.dataset.captured = close ? "true" : "false";
          element.dataset.sim = value.toFixed(2);
        }
      });
      caught.sort((a, b) => b.similarity - a.similarity);
      const key = caught.map((item) => item.text).join("|");
      if (key !== capturedKey) {
        capturedKey = key;
        setCaptured(caught);
        if (caught.length) setEverCaptured(true);
        const surprising = caught.filter((item) => item.note);
        if (surprising.length) setNotes((list) => [...list, ...surprising.filter((item) => !list.some((entry) => entry.text === item.text)).map((item) => ({ text: item.text, note: item.note! }))]);
      }
      if (!visitSent && on && stamp - holdStartRef.current > VISIT_HOLD_MS && caught.length && !gravity.visited.includes(star.tokenId)) {
        visitSent = true;
        dispatch({ type: "GRAVITY_MAGNET_VISITED", tokenId: star.tokenId });
        playNote(gravity.visited.length);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [dispatch, gravity.visited, particles, phase, reduced, star]);

  /* ---------- Part 2 · 注意力 ---------- */

  /** The star under a point: one of the others (pour), "back" for the target (pull back), or null. */
  const starAt = (point: Point): string | null => {
    const rect = fieldRect();
    const aspect = rect && rect.width > 0 ? rect.height / rect.width : 0.6;
    const distance = (other: Point) => Math.hypot(point.x - other.x, (point.y - other.y) * aspect);
    if (distance(TARGET) < HIT_RADIUS * 1.3) return "back";
    const hit = setup.others.map((id) => ({ id, d: distance(rowPoint(id)) })).filter((entry) => entry.d < HIT_RADIUS).sort((a, b) => a.d - b.d)[0];
    return hit?.id ?? null;
  };

  const setPour = (target: string | null) => {
    if (pouringRef.current === target) return;
    pouringRef.current = target;
    setPouring(target);
  };

  const inject = (byDemo = false) => {
    if (!ready || phase !== "focus") return;
    const current = energyRef.current;
    if (spent(current) < MIN_SPENT) {
      setMessage(`先把能量分給其他星（至少 ${pct(MIN_SPENT)}），再注入。`);
      return;
    }
    if (!byDemo) setDemo(false);
    setPour(null);
    playCrack();
    dispatch({ type: "GRAVITY_INJECT", scenario, energy: current });
  };

  // Pouring: while a star is held (mouse, Space, or a pointing hand), energy flows into it.
  useEffect(() => {
    if (phase !== "focus") return;
    let frame = 0;
    let last = performance.now();
    const model = modelEnergy(setup);
    const tick = (stamp: number) => {
      const dt = Math.min(0.05, Math.max(0, (stamp - last) / 1000));
      last = stamp;
      const target = pouringRef.current;
      if (demoRef.current) {
        // The idle demo eases toward the model's own split, then injects.
        const current = energyRef.current;
        const next = Object.fromEntries(Object.entries(current).map(([id, value]) => [id, value + ((model[id] ?? 0) * 0.96 - value) * (1 - Math.exp(-(reduced ? 12 : 1.6) * dt))]));
        energyRef.current = next;
        setEnergy(next);
        if (Object.entries(next).every(([id, value]) => Math.abs(value - (model[id] ?? 0) * 0.96) < 0.01)) {
          demoRef.current = false;
          actionsRef.current.inject(true);
        }
      } else if (target) {
        const amount = POUR_PER_SECOND * dt;
        const next = target === "back" ? pullBack(energyRef.current, amount) : pour(energyRef.current, target, amount);
        if (next !== energyRef.current) {
          energyRef.current = next;
          setEnergy(next);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, reduced, setup]);

  // After 注入: light flows in, the target flares, the model's weights are laid over, then the all-stars pass.
  useEffect(() => {
    if (phase !== "injected") return;
    const hit = window.setTimeout(() => setBoom(true), reduced ? 100 : FLOW_MS);
    const next = window.setTimeout(() => dispatch({ type: "GRAVITY_ALL_QUERY" }), reduced ? 900 : FLOW_MS + COMPARE_MS);
    return () => { window.clearTimeout(hit); window.clearTimeout(next); };
  }, [dispatch, phase, reduced]);

  useEffect(() => {
    if (phase !== "everyone") return;
    const timer = window.setTimeout(() => dispatch({ type: "GRAVITY_PREDICT", scenario }), reduced ? 900 : EVERYONE_MS);
    return () => window.clearTimeout(timer);
  }, [dispatch, phase, reduced, scenario]);

  useEffect(() => {
    if (phase !== "predicted") return;
    const timer = window.setTimeout(() => { setDrawn(true); playNote(4); }, reduced ? 300 : DRAW_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reduced]);

  /* ---------- Shared input ---------- */

  const startFocus = () => {
    if (!ready || phase !== "galaxy") return;
    dispatch({ type: "GRAVITY_FOCUS_START" });
  };

  /** The one big button: 拉遠 → 進入注意力 → 注入 → 看全部的星 → 預測下一個字. */
  const pressButton = () => {
    if (phase === "magnet") zoomOut();
    else if (phase === "galaxy") startFocus();
    else if (phase === "focus") inject();
    else if (phase === "injected") dispatch({ type: "GRAVITY_ALL_QUERY" });
    else if (phase === "everyone") dispatch({ type: "GRAVITY_PREDICT", scenario });
  };

  const runDemo = () => {
    if (!ready) return;
    if (phase === "magnet") {
      setDemo(true);
      setHold(true, CENTER);
    } else if (phase === "galaxy") startFocus();
    else if (phase === "focus") {
      setDemo(true);
      demoRef.current = true;
    }
  };

  useEffect(() => { actionsRef.current = { setHold, turnMagnet, pressButton, inject, runDemo, setPour, starAt }; });

  // The magnet demo: hold at the centre, switch to the next token every few seconds, 拉遠 once enough are seen.
  useEffect(() => {
    if (!demo || phase !== "magnet") return;
    const timer = window.setInterval(() => {
      if (gravity.visited.length >= needed) {
        setDemo(false);
        actionsRef.current.pressButton();
      } else if (gravity.visited.includes(stars[gravity.magnet % stars.length].tokenId)) actionsRef.current.turnMagnet(1);
    }, reduced ? 800 : DEMO_TURN_MS);
    return () => window.clearInterval(timer);
  }, [demo, gravity.magnet, gravity.visited, needed, phase, reduced, stars]);

  // 15 seconds without input: the station demonstrates itself (the galaxy view moves on after half that).
  useEffect(() => {
    if (!ready || !["magnet", "galaxy", "focus"].includes(phase)) return;
    lastInputRef.current = performance.now();
    const timer = window.setInterval(() => {
      if (demoRef.current) return;
      if (performance.now() - lastInputRef.current < (phase === "galaxy" ? IDLE_DEMO_MS / 2 : IDLE_DEMO_MS)) return;
      lastInputRef.current = performance.now();
      actionsRef.current.runDemo();
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase, ready]);

  /** Any input from the visitor: reset the idle clock and stop a running demo. */
  const touched = () => {
    lastInputRef.current = performance.now();
    if (demoRef.current) { demoRef.current = false; setDemo(false); }
  };

  const toFieldRef = useRef(toField);
  useEffect(() => { toFieldRef.current = toField; });
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  const touchedRef = useRef(touched);
  useEffect(() => { touchedRef.current = touched; });

  // Kinect-style hand events.
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<HandDetail>).detail;
      if (!detail) return;
      touchedRef.current();
      const point = toFieldRef.current(detail.x, detail.y);
      if (!point) return;
      const current = phaseRef.current;
      if (current === "magnet") {
        if (detail.phase === "grab") actionsRef.current.setHold(true, point);
        else if (detail.phase === "move") { if (holdingRef.current) actionsRef.current.setHold(true, point); }
        else actionsRef.current.setHold(false);
      } else if (current === "focus") {
        if (detail.phase === "grab") actionsRef.current.inject();
        else actionsRef.current.setPour(detail.phase === "move" ? actionsRef.current.starAt(point) : null);
      } else if (detail.phase === "grab") actionsRef.current.pressButton();
    };
    window.addEventListener(HAND_EVENT, handle);
    return () => window.removeEventListener(HAND_EVENT, handle);
  }, []);

  // Keyboard stands in for the hand camera (Space), the knob (↑ ↓) and the big button (Enter).
  useEffect(() => {
    if (!ready) return;
    const keys = [" ", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backspace"];
    const ignored = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, .presenter-panel")) return true;
      return Boolean(element?.closest("button") && (!element.closest(".gravity-shell") || element.closest(".scene-controls")));
    };
    const down = (event: KeyboardEvent) => {
      if (ignored(event) || !keys.includes(event.key)) return;
      event.preventDefault();
      if (event.repeat) return;
      touchedRef.current();
      const current = phaseRef.current;
      if (event.key === "Enter") actionsRef.current.pressButton();
      else if (current === "magnet") {
        if (event.key === " ") actionsRef.current.setHold(!holdingRef.current, holdingRef.current ? undefined : magnetPosRef.current);
        else if (event.key === "ArrowUp" || event.key === "ArrowRight") actionsRef.current.turnMagnet(1);
        else if (event.key === "ArrowDown" || event.key === "ArrowLeft") actionsRef.current.turnMagnet(-1);
      } else if (current === "galaxy") {
        if (event.key === " ") actionsRef.current.pressButton();
      } else if (current === "focus") {
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") setCursor((value) => (value - 1 + setup.others.length) % setup.others.length);
        else if (event.key === "ArrowRight" || event.key === "ArrowUp") setCursor((value) => (value + 1) % setup.others.length);
        else if (event.key === " ") actionsRef.current.setPour(setup.others[cursorRef.current]);
        else if (event.key === "Backspace") actionsRef.current.setPour("back");
      }
    };
    const up = (event: KeyboardEvent) => {
      if ((event.key === " " || event.key === "Backspace") && phaseRef.current === "focus") actionsRef.current.setPour(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [ready, setup]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    touched();
    if (!ready) return;
    const point = toField(event.clientX, event.clientY);
    if (!point) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (phase === "magnet") { setMessage(null); setHold(true, point); }
    else if (phase === "focus") { setMessage(null); setPour(starAt(point)); }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.buttons === 0) return;
    const point = toField(event.clientX, event.clientY);
    if (!point) return;
    if (phase === "magnet" && holdingRef.current) { touched(); setHold(true, point); }
    else if (phase === "focus") { touched(); setPour(starAt(point)); }
  };
  const onPointerUp = () => {
    if (phase === "magnet") setHold(false);
    if (phase === "focus") setPour(null);
  };

  /* ---------- What to show ---------- */

  const given = spent(energy);
  const liveReading = readEnergy(setup, energy, given);
  const liveHue = blendHue(energy, hueOf);
  const finalEnergy = gravity.energy ?? energy;
  const finalShares = shares(finalEnergy);
  const finalHue = blendHue(finalEnergy, hueOf);
  const score = gravity.score;
  const focusing = phase === "focus";
  const injected = phase === "injected";
  const afterInject = injected || phase === "everyone" || phase === "predicted";
  const inRow = phase === "everyone" || phase === "predicted";
  const done = phase === "predicted" && drawn;
  const heads = attentionHeads(scenario);
  const headCount = Math.min(3, heads.length);
  const pulls = useMemo(() => parallelPulls(scenario, Math.min(3, attentionHeads(scenario).length)), [scenario]);
  const candidates = useMemo(() => nextCandidates(scenario), [scenario]);
  const lastId = rowIds[rowIds.length - 1];
  const picked = gravity.picked || scenario.answer.tokens[0];
  const ringStops = (() => {
    const given = setup.others.filter((id) => energy[id] > 0.001);
    const ends = given.map((_, index) => given.slice(0, index + 1).reduce((sum, id) => sum + energy[id] * 100, 0));
    const parts = given.map((id, index) => `${hsl(hueOf(id))} ${(ends[index - 1] ?? 0).toFixed(2)}% ${ends[index].toFixed(2)}%`);
    parts.push(`rgba(233,238,244,.14) ${(ends[ends.length - 1] ?? 0).toFixed(2)}% 100%`);
    return `conic-gradient(${parts.join(", ")})`;
  })();
  /** In the all-stars pass each star takes on a little of the colours it attends to. */
  const everyoneHue = (id: string) => {
    const mine = pulls.filter((pull) => pull.from === id);
    return blendHue(Object.fromEntries([[id, 1], ...mine.map((pull) => [pull.to, pull.weight])]), hueOf);
  };
  const candidatePoint = (index: number): Point => {
    const spread = Math.min(70, candidates.length * 13);
    return { x: 50 - spread / 2 + (index * spread) / Math.max(1, candidates.length - 1), y: 66 + Math.abs(index - (candidates.length - 1) / 2) * 2.2 };
  };

  useVoiceLine(everCaptured, [SYSTEM_LINES.vectorFirstBeam]);
  useVoiceLine(focusing, SYSTEM_LINES.vectorAttention);
  useVoiceLine(done, [SYSTEM_LINES.vectorMerged]);
  const systemLine = done ? SYSTEM_LINES.vectorMerged.text : everCaptured && phase === "magnet" ? SYSTEM_LINES.vectorFirstBeam.text : null;

  const buttonLabel = { magnet: "拉遠", galaxy: "進入注意力", focus: "注入", injected: "看全部的星", everyone: "預測下一個字", predicted: "完成" }[phase];
  const buttonOn = ready && (phase === "magnet" ? gravity.visited.length >= needed : phase !== "predicted");
  const prompt = phase === "magnet" && gravity.visited.length >= needed && !demo ? "按下按鈕，拉遠看整片星空" : phase === "galaxy" ? "按下按鈕，進入注意力" : focusing && given >= 0.95 ? "按下注入" : null;
  const hint = (() => {
    if (message) return message;
    if (phase === "magnet") {
      if (demo) return `示範中：「${starText}」當磁星，越像的字被吸得越快、越緊。`;
      if (!holding) return `握住你的字「${starText}」（滑鼠按住、或按 Space），移動它，把跟它相像的字吸過來。`;
      if (!captured.length) return "握住了。引力正在把相像的字拉過來……";
      return `「${starText}」吸過來 ${captured.length} 個字，越近的越像；不相關的字被推開了。${gravity.visited.length < needed ? `轉動旋鈕（↑ ↓）換下一個字（${gravity.visited.length} / ${needed}）。` : ""}`;
    }
    if (phase === "galaxy") return `每個字都有自己的星系。這些位置是固定的：不管出現在哪一句話，「${targetText}」都落在同一個地方。（顏色只用來區分，不是模型的分類。）`;
    if (focusing) {
      if (demo) return "示範中：照模型的分法，把能量分出去。";
      if (given < 0.05) return `這句話裡的「${targetText}」，是什麼樣的${targetText}？按住上面的星把能量灌過去（← → 選星、按住 Space），按住中間的星可以收回。`;
      return `總量永遠是 100%：給一顆多，其他的就得少。還沒分出去的 ${pct(1 - given)} 留給它自己。準備好就按注入（Enter）。`;
    }
    if (injected) return boom ? `每顆星照分到的比例，把自己的資訊注入「${targetText}」；星星都還在原位，沒有合併。你的分法和模型的有 ${pct(score?.match ?? 0)} 相像。` : `光流照比例注入「${targetText}」……`;
    if (phase === "everyone") return `其實每一顆星都在同一瞬間做了同樣的事：每個字都去看其他字。還有好幾組注意力頭同時在算（例如：一組偏結構、一組偏情緒），結果疊在一起；真實模型會把這件事重複幾十層。`;
    return drawn
      ? `從最後一個 token「${tokenText(scenario, lastId)}」算出下一個字的機率，抽中了「${picked}」。它是答案的第一個字，帶去站 3。`
      : `從最後一個 token「${tokenText(scenario, lastId)}」出發：模型算出的不是一個字，而是一整排候選字的機率……`;
  })();

  return (
    <div
      className="scene-shell gravity-shell"
      data-gravity-phase={phase}
      data-gravity-magnet={star.tokenId}
      data-gravity-holding={holding}
      data-gravity-visited={gravity.visited.join(",")}
      data-gravity-captured={captured.map((item) => item.text).join(",")}
      data-gravity-energy={setup.others.map((id) => `${id}:${(energy[id] ?? 0).toFixed(2)}`).join(",")}
      data-gravity-reading={afterInject ? gravity.reading : liveReading}
      data-gravity-picked={gravity.picked}
      data-gravity-done={done}
    >
      <SceneHeading eyebrow={phase === "magnet" || phase === "galaxy" ? "站 2 · 星團引力 I · 找鄰居 VECTORIZE" : "站 2 · 星團引力 II · 分配注意力 ATTENTION"} title={phase === "magnet" || phase === "galaxy" ? "意思越像的字，住得越近。" : "同一個字，在不同句子裡意思不一樣。"} />
      <MissionCard
        station="站 2 · 星團引力"
        task={phase === "magnet" || phase === "galaxy"
          ? <>先<b>找鄰居</b>：握住你的字，把跟它相像的字吸過來。</>
          : <>再<b>分配注意力</b>：你只有一份能量，分給你覺得重要的字，看「{targetText}」變成什麼意思。</>}
        steps={[
          { text: "握住磁星，看哪些字被吸過來、哪些被推開", keys: ["按住拖曳", "Space"], done: gravity.visited.length > 0 },
          { text: `轉動旋鈕換下一個字（${Math.min(gravity.visited.length, needed)} / ${needed}）`, keys: ["↑", "↓"], done: gravity.visited.length >= needed },
          { text: "按下按鈕拉遠，看每個字的星系", keys: ["Enter"], done: phase !== "magnet" },
          { text: `把 100% 的能量分給其他字，決定「${targetText}」的意思`, keys: ["按住星", "← →", "Space"], done: afterInject },
          { text: "按下注入，看看 AI 怎麼分", keys: ["Enter"], done: inRow },
          { text: "看下一個字從候選機率裡被抽出來", done },
        ]}
        learned={`向量是每個字自己的位置：意思越像住得越近，但位置是固定的，還帶著資料裡的偏見。注意力是每個字把一份固定的注意力分給句子裡的其他字，吸收它們的資訊，「${targetText}」才有了這句話裡的意思。AI 不懂意思，它的分法來自它讀過的大量文字。`}
        showLearned={done}
      />

      <div
        ref={fieldRef}
        className={`gravity-field is-${phase}${holding ? " is-warped" : ""}${pouring ? " is-pouring" : ""}${done ? " is-done" : ""}`}
        data-entry-target="true"
        data-entry-order="1"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {phase === "magnet" && (
          <>
            <ol className="magnet-queue" aria-label="磁星順序">
              {stars.map((item, index) => (
                <li key={item.tokenId} className={`${index === gravity.magnet ? "is-current" : ""}${gravity.visited.includes(item.tokenId) ? " is-visited" : ""}`}>
                  {tokenText(scenario, item.tokenId)}{gravity.visited.includes(item.tokenId) ? " ✓" : ""}
                </li>
              ))}
            </ol>
            <div className="word-particles" aria-hidden="true">
              {particles.map((particle, index) => (
                <span key={particle.text} ref={(element) => { particleRefs.current[index] = element; }} className="word-particle" data-pull="idle" data-word={particle.text} style={{ left: `${particle.homeX}%`, top: `${particle.homeY}%` }}>
                  {particle.text}
                </span>
              ))}
            </div>
            <span
              role="img"
              className={`star is-magnet${holding ? " is-grabbed" : " is-suggested"}`}
              style={{ left: `${magnetPos.x}%`, top: `${magnetPos.y}%`, zIndex: 120, ["--glow" as string]: holding ? 1 : 0.7 }}
              aria-label={`磁星 ${starText}${holding ? "（抓住了）" : "（可以抓）"}`}
              data-transition-item="true"
              data-transition-id={`gravity-magnet-${star.tokenId}`}
              data-transition-role="discarded"
              data-transition-source="dom"
            >
              <i aria-hidden="true" />
              <strong>{starText}</strong>
              <small>#{tokens.find((token) => token.id === star.tokenId)?.tokenId}</small>
            </span>
            {captured.length > 0 && (
              <ol className="magnet-found" aria-label={`被 ${starText} 吸過來的字`}>
                {captured.slice(0, 6).map((item) => <li key={item.text} className={item.note ? "is-surprise" : ""}><b>{item.text}</b><small>相似度 {item.similarity.toFixed(2)}</small></li>)}
              </ol>
            )}
            {notes.length > 0 && <p className="magnet-note" role="status"><span>{notes[notes.length - 1].text}</span>{notes[notes.length - 1].note}</p>}
          </>
        )}

        {phase === "galaxy" && (
          <div className="galaxy-map" aria-label="每個字的星系">
            {stars.map((item) => {
              const center = galaxyLayout(stars.map((entry) => entry.tokenId), scenario.vectorSpace.tokenPositions)[item.tokenId];
              return (
                <div key={item.tokenId} className="galaxy" style={{ left: `${center.x}%`, top: `${center.y}%`, ["--star-color" as string]: hsl(hueOf(item.tokenId)) }}>
                  {item.neighbors.slice(0, 6).map((neighbor, index) => {
                    const angle = -Math.PI / 2 + ((index + 0.5) / 6 - 0.5) * Math.PI * 1.55 + hash01(neighbor.text) * 0.2;
                    const radius = 46 + (1 - neighbor.similarity) * 70;
                    return <span key={neighbor.text} className={`galaxy-word${neighbor.note ? " is-surprise" : ""}`} style={{ translate: `${Math.cos(angle) * radius}px ${Math.sin(angle) * radius * 0.7}px` }}>{neighbor.text}</span>;
                  })}
                  <i aria-hidden="true" />
                  <strong>{tokenText(scenario, item.tokenId)}</strong>
                  <small>{item.galaxy}</small>
                </div>
              );
            })}
          </div>
        )}

        {(focusing || afterInject) && (
          <>
            <svg className="gravity-beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {(focusing || injected) && setup.others.map((id) => {
                const from = rowPoint(id);
                const width = (injected ? finalEnergy[id] : energy[id]) ?? 0;
                return width > 0.005 ? <line key={id} className={injected ? "is-flow" : "is-energy"} x1={from.x} y1={from.y} x2={TARGET.x} y2={TARGET.y} style={{ stroke: hsl(hueOf(id)), strokeWidth: 0.6 + width * 14 }} /> : null;
              })}
              {phase === "everyone" && pulls.map((pull) => {
                const from = rowPoint(pull.from);
                const to = rowPoint(pull.to);
                const lift = 6 + pull.head * 7 + Math.abs(rowIds.indexOf(pull.to) - rowIds.indexOf(pull.from)) * 2.5;
                const midX = (from.x + to.x) / 2;
                return <path key={`${pull.from}-${pull.head}`} className="is-flow is-head" d={`M ${from.x} ${from.y} Q ${midX} ${from.y + lift * 2} ${to.x} ${to.y}`} style={{ stroke: `hsl(${HEAD_HUES[pull.head % HEAD_HUES.length]} 90% 66%)`, strokeWidth: 0.5 + pull.weight * 6, animationDelay: `${pull.head * 0.25}s` }} />;
              })}
              {phase === "predicted" && candidates.map((candidate, index) => {
                const from = rowPoint(lastId);
                const to = candidatePoint(index);
                return <line key={candidate.text} className={`is-flow${drawn && candidate.picked ? " is-picked" : ""}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ stroke: drawn && !candidate.picked ? "rgba(233,238,244,.18)" : hsl(hueOf(lastId)), strokeWidth: 0.4 + candidate.probability * 8 }} />;
              })}
            </svg>
            {rowIds.map((id) => {
              const isTarget = id === setup.targetId;
              const point = isTarget && !inRow ? TARGET : rowPoint(id);
              const share = energy[id] ?? 0;
              const color = isTarget && !inRow ? hsl(afterInject ? finalHue : liveHue) : phase === "everyone" ? hsl(everyoneHue(id)) : isTarget && afterInject ? hsl(finalHue) : hsl(hueOf(id));
              return (
                <span
                  key={id}
                  role="img"
                  className={`star focus-star${isTarget ? " is-target" : ""}${isTarget && !inRow ? " is-centre" : ""}${focusing && setup.others[cursor] === id ? " is-cursor" : ""}${pouring === id ? " is-poured" : ""}${injected && !isTarget && (finalEnergy[id] ?? 0) > 0.01 ? " is-giving" : ""}${injected && isTarget && boom ? " is-flared" : ""}${phase === "everyone" ? " is-querying" : ""}${phase === "predicted" && id === lastId ? " is-last" : ""}`}
                  style={{
                    left: `${point.x}%`, top: `${point.y}%`, zIndex: isTarget ? 130 : 90,
                    ["--glow" as string]: isTarget || inRow ? 1 : 0.35 + share * 1.6,
                    ["--star-color" as string]: color,
                    ["--power" as string]: score?.power ?? 1,
                  }}
                  aria-label={isTarget ? `目標星 ${targetText}：${afterInject ? gravity.reading : liveReading}` : `${tokenText(scenario, id)}，分到 ${pct(afterInject ? finalShares[id] ?? 0 : share)}`}
                  data-transition-item="true"
                  data-transition-id={`gravity-${id}`}
                  data-transition-role="discarded"
                  data-transition-source="dom"
                >
                  {isTarget && focusing && <span className="energy-ring" style={{ background: ringStops }} aria-hidden="true" />}
                  <i aria-hidden="true" />
                  <strong>{tokenText(scenario, id)}{isTarget && !afterInject && given < MIN_SPENT ? "？" : ""}</strong>
                  {!isTarget && focusing && <small>{pct(share)}</small>}
                  {isTarget && (focusing || injected) && <em className="live-reading" style={{ color: hsl(afterInject ? finalHue : liveHue, 74) }}>{afterInject ? gravity.reading : liveReading}</em>}
                  {phase === "predicted" && id === lastId && <small>最後一個 token</small>}
                </span>
              );
            })}
            {focusing && <p className="energy-pool" aria-live="polite">能量 100% · 已分出 {pct(given)}</p>}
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

        {injected && boom && (
          <div className="focus-compare" role="status" aria-label="你和模型的分法">
            <p className="compare-reading">你讀成：<b style={{ color: hsl(finalHue, 74) }}>{gravity.reading}</b><br />AI 讀成：<b>{setup.modelReading}</b>（示意）</p>
            <ul>
              {setup.others.map((id) => (
                <li key={id} className={setup.surprise?.tokenId === id ? "is-surprise" : ""}>
                  <span>{tokenText(scenario, id)}</span>
                  <span className="bars">
                    <i className="bar is-you" style={{ width: `${(finalShares[id] ?? 0) * 100}%`, background: hsl(hueOf(id)) }} />
                    <i className="bar is-model" style={{ width: `${(setup.model[id] ?? 0) * 100}%` }} />
                  </span>
                  <small>你 {pct(finalShares[id] ?? 0)} · AI {pct(setup.model[id] ?? 0)}</small>
                </li>
              ))}
            </ul>
            {setup.surprise && <p className="compare-surprise">{setup.surprise.text}</p>}
            <p className="compare-score">相像度 {pct(score?.match ?? 0)} · 專注度 {pct(score?.focus ?? 0)} · 亮度 ×{(score?.power ?? 1).toFixed(1)}</p>
          </div>
        )}
      </div>

      <div className="gravity-console" data-entry-target="true" data-entry-order="3">
        {systemLine && <p className="system-line" role="status"><span>系統</span>{systemLine}</p>}
        {prompt && <p className="gravity-prompt">{prompt}</p>}
        <p className="interaction-hint">{hint}</p>
        <div className="gravity-controls">
          <div className={`head-knob${phase === "magnet" && gravity.visited.includes(star.tokenId) && gravity.visited.length < needed ? " is-prompt" : ""}`} role="group" aria-label="磁星旋鈕">
            <button type="button" className="dial-step" aria-label="旋鈕往回轉" disabled={!ready || phase !== "magnet"} onClick={() => { touched(); turnMagnet(-1); }}>◀</button>
            <span className="knob-face" style={{ ["--turn" as string]: `${(gravity.magnet / stars.length) * 360}deg` }} aria-live="polite">
              <i aria-hidden="true" />
              <b>磁星 {gravity.magnet + 1} / {stars.length}</b>
              <small>「{starText}」</small>
            </span>
            <button type="button" className="dial-step" aria-label="旋鈕往前轉" disabled={!ready || phase !== "magnet"} onClick={() => { touched(); turnMagnet(1); }}>▶</button>
          </div>
          <button type="button" className={`collapse-button${prompt ? " is-prompt" : ""}`} disabled={!buttonOn} onClick={() => { touched(); pressButton(); }}>{buttonLabel}</button>
        </div>
      </div>
      <div className="scene-controls" data-entry-target="true" data-entry-order="4">
        <button type="button" className="primary-button" disabled={!ready || !done} onClick={() => dispatch({ type: "REQUEST_TRANSITION", target: "generation" })}>
          {done ? `帶著「${picked}」去站 3` : "抽出下一個字之後才能前進"}
        </button>
      </div>
    </div>
  );
}
