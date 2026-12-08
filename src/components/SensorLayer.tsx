import { useEffect, useRef, useState, type ReactNode } from "react";
import { KinectInterpreter, type KinectBody, type KinectCursor, type KinectMessage } from "../input/kinect";
import { LeapInterpreter, type LeapCursor, type LeapHand, type LeapMessage } from "../input/leap";
import { BLADE_EVENT_NAME, dispatchSensorEvents, HAND_EVENT_NAME, type SensorCursor, type SensorEvent } from "../input/sensorEvents";
import { useExperience } from "../app/ExperienceProvider";
import { INPUT_SOURCES, rememberSource, SOURCE_LABEL, type InputSource, type SensorSettings } from "../input/sensorSettings";

/**
 * The switchable input layer for testing sensors (?input=kinect | leap | mouse). Whatever the device, it ends up
 * as the same blade / hand events the stations already listen to, plus a hand cursor and a status line.
 * I switches the device (mouse → Kinect → Leap Motion), K opens a debug panel. Mouse and keyboard always work.
 */
export function SensorLayer({ settings }: { settings: SensorSettings }) {
  const [source, setSource] = useState<InputSource>(settings.source);
  const [debug, setDebug] = useState(false);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target instanceof Element && target.matches("input, textarea, select, [contenteditable='true']")) return;
      const key = event.key.toLowerCase();
      if (key === "k") setDebug((on) => !on);
      if (key === "i") {
        setSource((current) => {
          const next = INPUT_SOURCES[(INPUT_SOURCES.indexOf(current) + 1) % INPUT_SOURCES.length];
          rememberSource(next);
          return next;
        });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const { state } = useExperience();
  const tip = source === "mouse" ? null : GESTURE_TIP[state.scene] ?? "這一站先用滑鼠或鍵盤";

  return (
    <div className="sensor-layer" aria-hidden="true" data-sensor-source={source}>
      {tip && <div className="sensor-tip">✋ {tip}</div>}
      {source === "kinect" && <KinectInput settings={settings} debug={debug} />}
      {source === "leap" && <LeapInput settings={settings} debug={debug} />}
      {source === "mouse" && <StatusBar source="mouse" warning={false} text="用滑鼠和鍵盤操作" counts={null} />}
    </div>
  );
}

/** What to do with the hand at each station. */
const GESTURE_TIP: Record<string, string> = {
  tokenization: "揮刀：手往前伸，照中間箭頭的方向快速揮過句子",
  vector: "把手（圓圈游標）移到發光的外圈上，握拳＝拍下；拍完握拳一下按大按鈕",
};

/* ---------- Shared pieces ---------- */

interface Counts { slashes: number; grabs: number }

function StatusBar({ source, warning, text, counts }: { source: InputSource; warning: boolean; text: string; counts: Counts | null }) {
  return (
    <div className={`sensor-status${warning ? " is-warning" : ""}`}>
      <b>{SOURCE_LABEL[source]}</b>
      <span>{text}</span>
      {counts && <span className="sensor-counts">揮刀 {counts.slashes} · 抓取 {counts.grabs}</span>}
      <span className="sensor-hint">I 換裝置{source === "mouse" ? "" : " · K 面板"}</span>
    </div>
  );
}

function Cursor({ cursor }: { cursor: SensorCursor | null }) {
  if (!cursor) return null;
  return <div className={`sensor-cursor${cursor.fist ? " is-fist" : ""}${cursor.slashing ? " is-slashing" : ""}`} style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }} />;
}

type SocketState = "connecting" | "open" | "closed";

/**
 * Keeps a WebSocket to a local bridge open (retrying every 2 s) and hands each JSON message to `onMessage`.
 * `onClose` runs when the bridge goes away so anything still held can be let go.
 */
function useBridge<T>(url: string, onMessage: (data: T) => void, onClose: () => void) {
  const [socketState, setSocketState] = useState<SocketState>("connecting");
  const [rate, setRate] = useState(0);
  const handlers = useRef({ onMessage, onClose });
  useEffect(() => { handlers.current = { onMessage, onClose }; });

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry = 0;
    let stopped = false;
    let messages = 0;
    const rateTimer = window.setInterval(() => { setRate(messages); messages = 0; }, 1000);
    const connect = () => {
      if (stopped) return;
      setSocketState("connecting");
      try {
        socket = new WebSocket(url);
      } catch {
        retry = window.setTimeout(connect, 2000);
        return;
      }
      socket.onopen = () => setSocketState("open");
      socket.onclose = () => {
        setSocketState("closed");
        handlers.current.onClose();
        if (!stopped) retry = window.setTimeout(connect, 2000);
      };
      socket.onmessage = (message) => {
        let data: T;
        try { data = JSON.parse(String(message.data)) as T; } catch { return; }
        messages += 1;
        handlers.current.onMessage(data);
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(rateTimer);
      if (socket) { socket.onclose = null; socket.close(); }
      handlers.current.onClose();
    };
  }, [url]);

  return { socketState, rate };
}

/** Sends a step's events to the stations and counts slashes and grabs, for comparing devices. */
function useDispatch() {
  const [counts, setCounts] = useState<Counts>({ slashes: 0, grabs: 0 });
  const send = (events: SensorEvent[]) => {
    if (!events.length) return;
    dispatchSensorEvents(events);
    const slashes = events.filter((event) => event.name === BLADE_EVENT_NAME && event.detail.phase === "start").length;
    const grabs = events.filter((event) => event.name === HAND_EVENT_NAME && event.detail.phase === "grab").length;
    if (slashes || grabs) setCounts((current) => ({ slashes: current.slashes + slashes, grabs: current.grabs + grabs }));
  };
  return { counts, send };
}

/* ---------- Kinect ---------- */

/** Skeleton lines for the debug panel. */
const BONES: [string, string][] = [
  ["Head", "Neck"], ["Neck", "SpineShoulder"], ["SpineShoulder", "SpineMid"], ["SpineMid", "SpineBase"],
  ["SpineShoulder", "ShoulderLeft"], ["ShoulderLeft", "ElbowLeft"], ["ElbowLeft", "WristLeft"], ["WristLeft", "HandLeft"], ["HandLeft", "HandTipLeft"],
  ["SpineShoulder", "ShoulderRight"], ["ShoulderRight", "ElbowRight"], ["ElbowRight", "WristRight"], ["WristRight", "HandRight"], ["HandRight", "HandTipRight"],
  ["SpineBase", "HipLeft"], ["HipLeft", "KneeLeft"], ["KneeLeft", "AnkleLeft"],
  ["SpineBase", "HipRight"], ["HipRight", "KneeRight"], ["KneeRight", "AnkleRight"],
];
const HAND_LABEL: Record<string, string> = { Open: "張開", Closed: "握拳", Lasso: "剪刀手", Unknown: "看不清", NotTracked: "沒追到" };

function KinectInput({ settings, debug }: { settings: SensorSettings; debug: boolean }) {
  const [interpreter] = useState(() => new KinectInterpreter({ hand: settings.hand, flip: settings.flip }));
  const [sensor, setSensor] = useState<boolean | null>(null);
  const [people, setPeople] = useState(0);
  const [cursor, setCursor] = useState<KinectCursor | null>(null);
  const bodiesRef = useRef<{ bodies: KinectBody[]; selected: string | null }>({ bodies: [], selected: null });
  const { counts, send } = useDispatch();

  const { socketState, rate } = useBridge<KinectMessage>(
    settings.kinectUrl,
    (data) => {
      if (data.type === "status") { setSensor(data.available); return; }
      if (data.type !== "bodies") return;
      const step = interpreter.step(data.bodies, performance.now(), window.innerWidth, window.innerHeight);
      send(step.events);
      bodiesRef.current = { bodies: data.bodies, selected: step.body?.id ?? null };
      setCursor(step.cursor);
      setPeople(step.people);
      setSensor(true);
    },
    () => {
      dispatchSensorEvents(interpreter.step([], performance.now(), window.innerWidth, window.innerHeight).events);
      setCursor(null);
      setPeople(0);
      setSensor(null);
    },
  );

  const text =
    socketState !== "open" ? `連不到橋接程式（${settings.kinectUrl}），請先開 kinect-bridge\\start-bridge.bat`
      : sensor === false ? "橋接程式有開，但找不到感測器（檢查電源、轉接器、USB 3.0）"
        : people === 0 ? `已連線 · 沒看到人（站到 1.5～2.5 公尺）· ${rate} fps`
          : `${people} 人 · ${cursor ? `${cursor.side === "right" ? "右" : "左"}手 ${HAND_LABEL[cursor.rawState] ?? cursor.rawState}${cursor.fist ? "（抓住）" : ""}${cursor.slashing ? " · 揮刀中" : ""}` : "手沒追到"} · ${rate} fps`;

  const draw = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => {
    const { bodies, selected } = bodiesRef.current;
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
  };

  return (
    <>
      <Cursor cursor={cursor} />
      <StatusBar source="kinect" warning={socketState !== "open" || sensor === false} text={text} counts={counts} />
      {debug && (
        <DebugPanel draw={draw}>
          金色＝目前操作的人。手：綠＝張開，紅＝握拳，藍＝剪刀手，灰＝看不清。{cursor ? ` 手速 ${cursor.speed.toFixed(1)} m/s` : ""}
        </DebugPanel>
      )}
    </>
  );
}

/* ---------- Leap Motion ---------- */

function LeapInput({ settings, debug }: { settings: SensorSettings; debug: boolean }) {
  const [interpreter] = useState(() => new LeapInterpreter({ hand: settings.hand, flip: settings.flip }));
  const [status, setStatus] = useState<{ service: boolean; available: boolean } | null>(null);
  const [hands, setHands] = useState(0);
  const [deviceFps, setDeviceFps] = useState(0);
  const [cursor, setCursor] = useState<LeapCursor | null>(null);
  const handsRef = useRef<LeapHand[]>([]);
  const { counts, send } = useDispatch();

  const { socketState, rate } = useBridge<LeapMessage>(
    settings.leapUrl,
    (data) => {
      if (data.type === "status") { setStatus({ service: data.service, available: data.available }); return; }
      if (data.type !== "hands") return;
      const step = interpreter.step(data.hands, performance.now(), window.innerWidth, window.innerHeight);
      send(step.events);
      handsRef.current = data.hands;
      setCursor(step.cursor);
      setHands(step.hands);
      setDeviceFps(Math.round(data.fps));
      setStatus((current) => (current?.available ? current : { service: true, available: true }));
    },
    () => {
      dispatchSensorEvents(interpreter.step([], performance.now(), window.innerWidth, window.innerHeight).events);
      setCursor(null);
      setHands(0);
      setStatus(null);
    },
  );

  const text =
    socketState !== "open" ? `連不到橋接程式（${settings.leapUrl}），請先開 leap-bridge\\start-bridge.bat`
      : status && !status.service ? "橋接程式有開，但連不到 Ultraleap Tracking 服務（開 Ultraleap Control Panel 看看）"
        : status && !status.available ? "已連到 Ultraleap 服務，但找不到 Leap Motion（檢查 USB 線）"
          : hands === 0 ? `已連線 · 沒看到手（手放在裝置上方 15～40 公分）· ${deviceFps} fps`
            : `${hands} 隻手 · ${cursor ? `${cursor.side === "right" ? "右" : "左"}手 握 ${Math.round(cursor.grab * 100)}%${cursor.fist ? "（抓住）" : ""}${cursor.slashing ? " · 揮刀中" : ""}` : ""} · 裝置 ${deviceFps} fps · 網頁 ${rate}/s`;

  // Debug: the space above the device seen from the front (x, y), with the cursor box and each hand's grab.
  const draw = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => {
    const mm = canvas.height / 500;
    const sx = (x: number) => canvas.width / 2 + x * mm * (settings.flip ? -1 : 1);
    const sy = (y: number) => canvas.height - 12 - y * mm;
    ctx.fillStyle = "rgba(150, 180, 220, 0.6)";
    ctx.fillRect(sx(-40), sy(0), 80 * mm, 6);
    ctx.strokeStyle = "rgba(150, 180, 220, 0.35)";
    ctx.setLineDash([4, 4]);
    const box = { w: 300, h: 220, cy: 230 };
    ctx.strokeRect(sx(-box.w / 2), sy(box.cy + box.h / 2), box.w * mm, box.h * mm);
    ctx.setLineDash([]);
    for (const hand of handsRef.current) {
      const x = sx(hand.palm[0]);
      const y = sy(hand.palm[1]);
      ctx.fillStyle = hand.grab >= 0.8 ? "#ff6b6b" : hand.grab <= 0.4 ? "#7cf0b0" : "#ffd38a";
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(230, 238, 255, 0.9)";
      ctx.font = "11px system-ui";
      ctx.fillText(`${hand.side === "right" ? "右" : "左"} 握${Math.round(hand.grab * 100)}% ${Math.round(hand.palm[1])}mm`, x + 14, y + 4);
    }
  };

  return (
    <>
      <Cursor cursor={cursor} />
      <StatusBar source="leap" warning={socketState !== "open" || (status !== null && !status.available)} text={text} counts={counts} />
      {debug && (
        <DebugPanel draw={draw}>
          從正面看裝置上方。虛線框＝游標範圍。手：綠＝張開，黃＝半握，紅＝握拳。{cursor ? ` 手速 ${cursor.speed.toFixed(1)} m/s` : ""}
        </DebugPanel>
      )}
    </>
  );
}

function DebugPanel({ draw, children }: { draw: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void; children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; });
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawRef.current(ctx, canvas);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="sensor-debug">
      <canvas ref={canvasRef} width={320} height={260} />
      <p>{children}</p>
    </div>
  );
}
