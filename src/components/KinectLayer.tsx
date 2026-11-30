import { useEffect, useRef, useState } from "react";
import { KinectInterpreter, type KinectBody, type KinectCursor, type KinectMessage, type kinectSettings } from "../input/kinect";

type Settings = NonNullable<ReturnType<typeof kinectSettings>>;

interface Status {
  socket: "connecting" | "open" | "closed";
  sensor: boolean | null;
  people: number;
  fps: number;
}

/** Skeleton lines for the debug panel. */
const BONES: [string, string][] = [
  ["Head", "Neck"], ["Neck", "SpineShoulder"], ["SpineShoulder", "SpineMid"], ["SpineMid", "SpineBase"],
  ["SpineShoulder", "ShoulderLeft"], ["ShoulderLeft", "ElbowLeft"], ["ElbowLeft", "WristLeft"], ["WristLeft", "HandLeft"], ["HandLeft", "HandTipLeft"],
  ["SpineShoulder", "ShoulderRight"], ["ShoulderRight", "ElbowRight"], ["ElbowRight", "WristRight"], ["WristRight", "HandRight"], ["HandRight", "HandTipRight"],
  ["SpineBase", "HipLeft"], ["HipLeft", "KneeLeft"], ["KneeLeft", "AnkleLeft"],
  ["SpineBase", "HipRight"], ["HipRight", "KneeRight"], ["KneeRight", "AnkleRight"],
];

const HAND_LABEL: Record<string, string> = { Open: "張開", Closed: "握拳", Lasso: "剪刀手", Unknown: "看不清", NotTracked: "沒追到" };

/**
 * Connects to the Kinect bridge, turns body frames into the stations' blade / hand events, and shows a
 * hand cursor plus a small status line. K toggles a skeleton panel for testing.
 */
export function KinectLayer({ settings }: { settings: Settings }) {
  const [status, setStatus] = useState<Status>({ socket: "connecting", sensor: null, people: 0, fps: 0 });
  const [cursor, setCursor] = useState<KinectCursor | null>(null);
  const [debug, setDebug] = useState(false);
  const bodiesRef = useRef<{ bodies: KinectBody[]; selected: string | null }>({ bodies: [], selected: null });
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const interpreter = new KinectInterpreter({ hand: settings.hand, flip: settings.flip });
    let socket: WebSocket | null = null;
    let retry = 0;
    let stopped = false;
    let frames = 0;
    const fpsTimer = window.setInterval(() => {
      setStatus((current) => ({ ...current, fps: frames }));
      frames = 0;
    }, 1000);
    const connect = () => {
      if (stopped) return;
      setStatus((current) => ({ ...current, socket: "connecting" }));
      try {
        socket = new WebSocket(settings.url);
      } catch {
        retry = window.setTimeout(connect, 2000);
        return;
      }
      socket.onopen = () => setStatus((current) => ({ ...current, socket: "open" }));
      socket.onclose = () => {
        setStatus((current) => ({ ...current, socket: "closed", sensor: null, people: 0 }));
        // Let go of anything still held, then try again.
        const step = interpreter.step([], performance.now(), window.innerWidth, window.innerHeight);
        step.events.forEach((event) => window.dispatchEvent(new CustomEvent(event.name, { detail: event.detail })));
        setCursor(null);
        if (!stopped) retry = window.setTimeout(connect, 2000);
      };
      socket.onmessage = (message) => {
        let data: KinectMessage;
        try { data = JSON.parse(String(message.data)) as KinectMessage; } catch { return; }
        if (data.type === "status") {
          setStatus((current) => ({ ...current, sensor: data.available }));
          return;
        }
        if (data.type !== "bodies") return;
        frames += 1;
        const step = interpreter.step(data.bodies, performance.now(), window.innerWidth, window.innerHeight);
        step.events.forEach((event) => window.dispatchEvent(new CustomEvent(event.name, { detail: event.detail })));
        bodiesRef.current = { bodies: data.bodies, selected: step.body?.id ?? null };
        setCursor(step.cursor);
        setStatus((current) => (current.people === step.people && current.sensor ? current : { ...current, people: step.people, sensor: true }));
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(fpsTimer);
      socket?.close();
    };
  }, [settings]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.matches("input, textarea, select, [contenteditable='true']")) return;
      if (event.key.toLowerCase() === "k" && !event.repeat) setDebug((on) => !on);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  // Skeleton panel: front view, the selected visitor in gold.
  useEffect(() => {
    if (!debug) return;
    let frame = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const { bodies, selected } = bodiesRef.current;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = canvas.height / 2.6;
        const sx = (x: number) => canvas.width / 2 + x * scale * (settings.flip ? -1 : 1);
        const sy = (y: number) => canvas.height * 0.45 - y * scale;
        for (const body of bodies) {
          const mine = body.id === selected;
          ctx.strokeStyle = mine ? "rgba(255, 214, 120, 0.95)" : "rgba(150, 180, 220, 0.5)";
          ctx.lineWidth = mine ? 2 : 1;
          for (const [a, b] of BONES) {
            const ja = body.joints[a];
            const jb = body.joints[b];
            if (!ja || !jb || !ja[3] || !jb[3]) continue;
            ctx.beginPath();
            ctx.moveTo(sx(ja[0]), sy(ja[1]));
            ctx.lineTo(sx(jb[0]), sy(jb[1]));
            ctx.stroke();
          }
          for (const [joint, state] of [["HandLeft", body.handLeft], ["HandRight", body.handRight]] as const) {
            const j = body.joints[joint];
            if (!j || !j[3]) continue;
            ctx.fillStyle = state === "Closed" ? "#ff6b6b" : state === "Open" ? "#7cf0b0" : state === "Lasso" ? "#8fb7ff" : "#888";
            ctx.beginPath();
            ctx.arc(sx(j[0]), sy(j[1]), mine ? 7 : 5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [debug, settings.flip]);

  const line =
    status.socket !== "open"
      ? `Kinect：連不到橋接程式（${settings.url}），請先開 start-bridge.bat`
      : status.sensor === false
        ? "Kinect：橋接程式有開，但找不到感測器（檢查電源、轉接器、USB 3.0）"
        : status.people === 0
          ? `Kinect：已連線 · 沒看到人（站到 1～3 公尺內）· ${status.fps} fps`
          : `Kinect：${status.people} 人 · ${cursor ? `${cursor.side === "right" ? "右" : "左"}手 ${HAND_LABEL[cursor.rawState] ?? cursor.rawState}${cursor.fist ? "（抓住）" : ""}${cursor.slashing ? " · 揮刀中" : ""}` : "手沒追到"} · ${status.fps} fps`;

  return (
    <div className="kinect-layer" aria-hidden="true">
      {cursor && (
        <div
          className={`kinect-cursor${cursor.fist ? " is-fist" : ""}${cursor.slashing ? " is-slashing" : ""}`}
          style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}
        />
      )}
      <div className={`kinect-status${status.socket === "open" && status.sensor !== false ? "" : " is-warning"}`}>{line}<span className="kinect-hint">K 骨架</span></div>
      {debug && (
        <div className="kinect-debug">
          <canvas ref={canvasRef} width={320} height={260} />
          <p>金色＝目前操作的人。手：綠＝張開，紅＝握拳，藍＝剪刀手，灰＝看不清。{cursor ? ` 手速 ${cursor.speed.toFixed(1)} m/s` : ""}</p>
        </div>
      )}
    </div>
  );
}
