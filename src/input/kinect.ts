/**
 * Kinect v2 → the exhibition's input events.
 *
 * kinect-bridge/KinectBridge.exe (Windows, Kinect SDK 2.0) streams body frames over a WebSocket. This
 * file turns them into the same window events the mouse already drives:
 *  - station 1: BLADE_EVENT (start / move / end) when the hand swings fast = a slash;
 *  - station 2: HAND_EVENT (grab / move / open) from Kinect's built-in fist detection (HandState "Closed").
 * The interpreter is pure (frames in, events out) so it can be unit tested and tuned without the sensor.
 */

export type KinectHandState = "Unknown" | "NotTracked" | "Open" | "Closed" | "Lasso";
/** [x, y, z, state] — metres in Kinect camera space; state 0 not tracked, 1 inferred, 2 tracked. */
export type KinectJoint = [number, number, number, number];

export interface KinectBody {
  id: string;
  handLeft: KinectHandState;
  handLeftConfidence: "Low" | "High";
  handRight: KinectHandState;
  handRightConfidence: "Low" | "High";
  joints: Record<string, KinectJoint>;
}

export type KinectMessage =
  | { type: "bodies"; t: number; bodies: KinectBody[] }
  | { type: "status"; available: boolean };

export type HandSide = "left" | "right";

/** Every number worth tuning on site lives here. */
export const KINECT_TUNING = {
  /** Width / height (metres) of the box in front of the visitor that maps onto the whole screen. */
  boxWidth: 0.8,
  boxHeight: 0.55,
  /** The box centre sits this far below the shoulder of the active hand. */
  boxDrop: 0.12,
  /** 0..1, how much of each new hand position is used (lower = smoother but laggier cursor). */
  smoothing: 0.55,
  /** A slash starts above this hand speed (m/s) and ends after it stays below slashEndSpeed for slashEndMs. */
  slashStartSpeed: 1.5,
  slashEndSpeed: 0.7,
  slashEndMs: 120,
  /** After a slash, ignore swings for this long so pulling the hand back is not a second (wrong-way) slash. */
  slashCooldownMs: 450,
  /** The hand must be at least this far in front of its shoulder (metres) to hold the blade. */
  slashMinReach: 0.15,
  /** Consecutive frames (30 per second) of "Closed" before a fist counts, and of "Open" before it lets go. */
  fistFrames: 3,
  openFrames: 4,
  /** In "auto" hand mode, the other hand must be this much further forward (metres) to take over. */
  handSwitchMargin: 0.1,
} as const;

export interface KinectOptions {
  hand: HandSide | "auto";
  /** Flip left / right if the cursor moves the wrong way. */
  flip: boolean;
  tuning: typeof KINECT_TUNING;
}

export const BLADE_EVENT_NAME = "before-the-answer:blade";
export const HAND_EVENT_NAME = "before-the-answer:hand";

export type KinectEvent =
  | { name: typeof BLADE_EVENT_NAME; detail: { phase: "start" | "move" | "end"; x: number; y: number } }
  | { name: typeof HAND_EVENT_NAME; detail: { phase: "grab" | "move" | "open"; x: number; y: number } };

export interface KinectCursor {
  x: number;
  y: number;
  side: HandSide;
  fist: boolean;
  slashing: boolean;
  rawState: KinectHandState;
  speed: number;
}

export interface KinectStep {
  events: KinectEvent[];
  cursor: KinectCursor | null;
  body: KinectBody | null;
  people: number;
}

const tracked = (joint: KinectJoint | undefined): joint is KinectJoint => !!joint && joint[3] > 0;

export class KinectInterpreter {
  private bodyId: string | null = null;
  private side: HandSide = "right";
  private smooth: { x: number; y: number } | null = null;
  private lastRaw: { x: number; y: number; at: number } | null = null;
  private slashing = false;
  private slowSince: number | null = null;
  private cooldownUntil = 0;
  private fist = false;
  private closedRun = 0;
  private openRun = 0;
  private readonly options: KinectOptions;

  constructor(options: Partial<KinectOptions> = {}) {
    this.options = { hand: "auto", flip: false, tuning: KINECT_TUNING, ...options };
    if (this.options.hand !== "auto") this.side = this.options.hand;
  }

  /** Feed one body frame. `now` in ms, `width` / `height` = the screen in CSS pixels. */
  step(bodies: KinectBody[], now: number, width: number, height: number): KinectStep {
    const events: KinectEvent[] = [];
    const usable = bodies.filter((body) => tracked(body.joints.SpineShoulder) && tracked(body.joints.SpineBase));
    const body = this.pickBody(usable);
    if (!body) {
      this.release(events);
      return { events, cursor: null, body: null, people: usable.length };
    }
    const side = this.pickSide(body);
    const suffix = side === "right" ? "Right" : "Left";
    const hand = body.joints[`Hand${suffix}`];
    const shoulder = body.joints[`Shoulder${suffix}`] ?? body.joints.SpineShoulder;
    if (!tracked(hand) || !tracked(shoulder)) {
      this.release(events);
      return { events, cursor: null, body, people: usable.length };
    }
    if (side !== this.side) {
      // A new hand takes over: let go of whatever the old one was doing.
      this.release(events);
      this.side = side;
    }
    const t = this.options.tuning;

    // Screen position: a box in front of the active shoulder maps onto the whole screen.
    // Camera-space x grows toward the visitor's right, which is screen right for a mirror-like view.
    const dx = (hand[0] - shoulder[0]) * (this.options.flip ? -1 : 1);
    const dy = hand[1] - (shoulder[1] - t.boxDrop);
    const nx = Math.min(1, Math.max(0, 0.5 + dx / t.boxWidth));
    const ny = Math.min(1, Math.max(0, 0.5 - dy / t.boxHeight));
    const target = { x: nx * width, y: ny * height };
    this.smooth = this.smooth
      ? { x: this.smooth.x + (target.x - this.smooth.x) * t.smoothing, y: this.smooth.y + (target.y - this.smooth.y) * t.smoothing }
      : target;
    const point = { x: Math.round(this.smooth.x), y: Math.round(this.smooth.y) };

    // Hand speed in the plane facing the sensor (m/s).
    let speed = 0;
    if (this.lastRaw && now > this.lastRaw.at) speed = Math.hypot(hand[0] - this.lastRaw.x, hand[1] - this.lastRaw.y) / ((now - this.lastRaw.at) / 1000);
    const previous = this.lastPoint ?? point;
    this.lastRaw = { x: hand[0], y: hand[1], at: now };

    // Fist: Kinect's own HandState, debounced. Lasso / Unknown / NotTracked keep the current state.
    const state = side === "right" ? body.handRight : body.handLeft;
    if (state === "Closed") { this.closedRun += 1; this.openRun = 0; }
    else if (state === "Open") { this.openRun += 1; this.closedRun = 0; }
    events.push({ name: HAND_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
    if (!this.fist && this.closedRun >= t.fistFrames) {
      this.fist = true;
      events.push({ name: HAND_EVENT_NAME, detail: { phase: "grab", x: point.x, y: point.y } });
    } else if (this.fist && this.openRun >= t.openFrames) {
      this.fist = false;
      events.push({ name: HAND_EVENT_NAME, detail: { phase: "open", x: point.x, y: point.y } });
    }

    // Slash: a fast swing with the hand held out in front.
    const reach = shoulder[2] - hand[2];
    if (!this.slashing) {
      if (speed >= t.slashStartSpeed && reach >= t.slashMinReach && now >= this.cooldownUntil) {
        this.slashing = true;
        this.slowSince = null;
        events.push({ name: BLADE_EVENT_NAME, detail: { phase: "start", x: previous.x, y: previous.y } });
        events.push({ name: BLADE_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
      }
    } else {
      events.push({ name: BLADE_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
      if (speed < t.slashEndSpeed) {
        this.slowSince ??= now;
        if (now - this.slowSince >= t.slashEndMs) this.endSlash(events, now);
      } else this.slowSince = null;
    }
    this.lastPoint = point;

    return {
      events,
      cursor: { ...point, side, fist: this.fist, slashing: this.slashing, rawState: state, speed },
      body,
      people: usable.length,
    };
  }

  private lastPoint: { x: number; y: number } | null = null;

  /** The visitor stays selected while tracked; otherwise the person nearest the sensor. */
  private pickBody(bodies: KinectBody[]): KinectBody | null {
    const kept = bodies.find((body) => body.id === this.bodyId);
    if (kept) return kept;
    const nearest = [...bodies].sort((a, b) => a.joints.SpineBase[2] - b.joints.SpineBase[2])[0] ?? null;
    if (nearest?.id !== this.bodyId) this.resetMotion();
    this.bodyId = nearest?.id ?? null;
    return nearest;
  }

  /** Auto mode: whichever hand is held further forward, with a margin so it does not flicker. */
  private pickSide(body: KinectBody): HandSide {
    if (this.options.hand !== "auto") return this.options.hand;
    const forward = (suffix: "Left" | "Right") => {
      const hand = body.joints[`Hand${suffix}`];
      const shoulder = body.joints[`Shoulder${suffix}`];
      return tracked(hand) && tracked(shoulder) ? shoulder[2] - hand[2] : -Infinity;
    };
    const right = forward("Right");
    const left = forward("Left");
    const margin = this.options.tuning.handSwitchMargin;
    if (this.side === "right" && left > right + margin) return "left";
    if (this.side === "left" && right > left + margin) return "right";
    return this.side;
  }

  private endSlash(events: KinectEvent[], now: number) {
    if (!this.slashing) return;
    this.slashing = false;
    this.slowSince = null;
    this.cooldownUntil = now + this.options.tuning.slashCooldownMs;
    const at = this.lastPoint ?? { x: 0, y: 0 };
    events.push({ name: BLADE_EVENT_NAME, detail: { phase: "end", x: at.x, y: at.y } });
  }

  private release(events: KinectEvent[]) {
    const at = this.lastPoint ?? { x: 0, y: 0 };
    if (this.slashing) {
      this.slashing = false;
      events.push({ name: BLADE_EVENT_NAME, detail: { phase: "end", x: at.x, y: at.y } });
    }
    if (this.fist) {
      this.fist = false;
      events.push({ name: HAND_EVENT_NAME, detail: { phase: "open", x: at.x, y: at.y } });
    }
    this.resetMotion();
  }

  private resetMotion() {
    this.smooth = null;
    this.lastRaw = null;
    this.lastPoint = null;
    this.closedRun = 0;
    this.openRun = 0;
  }
}

/** `?kinect` turns the sensor on. `?kinect=8282` picks another bridge port. `?kinectHand=left|right`, `?kinectFlip=1`. */
export function kinectSettings(search = window.location.search): { url: string; hand: HandSide | "auto"; flip: boolean } | null {
  const params = new URLSearchParams(search);
  if (!params.has("kinect")) return null;
  const value = params.get("kinect") ?? "";
  const port = /^\d{2,5}$/.test(value) ? value : "8181";
  const handParam = params.get("kinectHand");
  const hand = handParam === "left" || handParam === "right" ? handParam : "auto";
  return { url: `ws://127.0.0.1:${port}`, hand, flip: params.get("kinectFlip") === "1" };
}
