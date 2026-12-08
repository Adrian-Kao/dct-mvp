/**
 * Leap Motion Controller → the exhibition's input events.
 *
 * leap-bridge/LeapBridge.exe (Windows, Ultraleap Hyperion / Gemini, LeapC) streams hand frames over a WebSocket.
 * This file turns them into the same window events the mouse already drives:
 *  - station 1 切西瓜: BLADE_EVENT (start / move / end) when the palm swings fast = a slash;
 *  - station 2 星團引力: HAND_EVENT (grab / move / open) from Leap's grab strength (0 open … 1 fist).
 * The interpreter is pure (frames in, events out) so it can be unit tested and tuned without the device.
 *
 * Leap coordinates: millimetres from the centre of the device lying flat on the table, x to the visitor's
 * right, y up, z toward the visitor. The hand hovers roughly 10–40 cm above it.
 */

import { BLADE_EVENT_NAME, HAND_EVENT_NAME, type SensorCursor, type SensorEvent } from "./sensorEvents";

export type LeapVector = [number, number, number];

export interface LeapHand {
  id: number;
  side: "left" | "right";
  confidence: number;
  palm: LeapVector;
  /** mm/s */
  velocity: LeapVector;
  normal: LeapVector;
  /** 0 = open hand, 1 = fist. */
  grab: number;
  pinch: number;
  visibleMs: number;
}

export type LeapMessage =
  | { type: "hands"; t: number; fps: number; hands: LeapHand[] }
  | { type: "status"; service: boolean; available: boolean };

/** Every number worth tuning on site lives here. */
export const LEAP_TUNING = {
  /** The box above the device (mm) that maps onto the whole screen: centre height, width and height. */
  centerY: 230,
  boxWidth: 300,
  boxHeight: 220,
  /** 0..1, how much of each new palm position is used (lower = smoother but laggier cursor). */
  smoothing: 0.5,
  /** A slash starts above this palm speed (m/s, across the screen, depth ignored) and ends after it stays below slashEndSpeed for slashEndMs. */
  slashStartSpeed: 1.0,
  slashEndSpeed: 0.4,
  slashEndMs: 90,
  /** After a slash, ignore swings for this long so pulling the hand back is not a second (wrong-way) slash. */
  slashCooldownMs: 400,
  /** Grab strength above fistOn for fistMs = a fist; below fistOff for openMs = open again (the gap stops flicker). */
  fistOn: 0.8,
  fistOff: 0.4,
  fistMs: 70,
  openMs: 110,
} as const;

export type LeapHandChoice = "left" | "right" | "auto";

export interface LeapOptions {
  hand: LeapHandChoice;
  flip: boolean;
  tuning: typeof LEAP_TUNING;
}

export interface LeapCursor extends SensorCursor {
  side: "left" | "right";
  grab: number;
  pinch: number;
}

export interface LeapStep {
  events: SensorEvent[];
  cursor: LeapCursor | null;
  hands: number;
}

export class LeapInterpreter {
  private handId: number | null = null;
  private smooth: { x: number; y: number } | null = null;
  private lastPoint: { x: number; y: number } | null = null;
  private slashing = false;
  private slowSince: number | null = null;
  private cooldownUntil = 0;
  private fist = false;
  private closedSince: number | null = null;
  private openSince: number | null = null;
  private readonly options: LeapOptions;

  constructor(options: Partial<LeapOptions> = {}) {
    this.options = { hand: "auto", flip: false, tuning: LEAP_TUNING, ...options };
  }

  /** Feed one hand frame. `now` in ms, `width` / `height` = the screen in CSS pixels. */
  step(hands: LeapHand[], now: number, width: number, height: number): LeapStep {
    const events: SensorEvent[] = [];
    const hand = this.pickHand(hands);
    if (!hand) {
      this.release(events);
      return { events, cursor: null, hands: hands.length };
    }
    const t = this.options.tuning;

    const dx = hand.palm[0] * (this.options.flip ? -1 : 1);
    const dy = hand.palm[1] - t.centerY;
    const nx = Math.min(1, Math.max(0, 0.5 + dx / t.boxWidth));
    const ny = Math.min(1, Math.max(0, 0.5 - dy / t.boxHeight));
    const target = { x: nx * width, y: ny * height };
    this.smooth = this.smooth
      ? { x: this.smooth.x + (target.x - this.smooth.x) * t.smoothing, y: this.smooth.y + (target.y - this.smooth.y) * t.smoothing }
      : target;
    const point = { x: Math.round(this.smooth.x), y: Math.round(this.smooth.y) };
    const previous = this.lastPoint ?? point;
    const speed = Math.hypot(hand.velocity[0], hand.velocity[1]) / 1000;

    // Fist from grab strength, with a gap between on and off and a short hold so it does not flicker.
    events.push({ name: HAND_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
    if (!this.fist) {
      this.closedSince = hand.grab >= t.fistOn ? (this.closedSince ?? now) : null;
      if (this.closedSince !== null && now - this.closedSince >= t.fistMs) {
        this.fist = true;
        this.openSince = null;
        events.push({ name: HAND_EVENT_NAME, detail: { phase: "grab", x: point.x, y: point.y } });
      }
    } else {
      this.openSince = hand.grab <= t.fistOff ? (this.openSince ?? now) : null;
      if (this.openSince !== null && now - this.openSince >= t.openMs) {
        this.fist = false;
        this.closedSince = null;
        events.push({ name: HAND_EVENT_NAME, detail: { phase: "open", x: point.x, y: point.y } });
      }
    }

    // Slash: a fast swing across the screen.
    if (!this.slashing) {
      if (speed >= t.slashStartSpeed && now >= this.cooldownUntil) {
        this.slashing = true;
        this.slowSince = null;
        events.push({ name: BLADE_EVENT_NAME, detail: { phase: "start", x: previous.x, y: previous.y } });
        events.push({ name: BLADE_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
      }
    } else {
      events.push({ name: BLADE_EVENT_NAME, detail: { phase: "move", x: point.x, y: point.y } });
      if (speed < t.slashEndSpeed) {
        this.slowSince ??= now;
        if (now - this.slowSince >= t.slashEndMs) this.endSlash(events, now, point);
      } else {
        this.slowSince = null;
      }
    }
    this.lastPoint = point;

    return {
      events,
      cursor: { ...point, fist: this.fist, slashing: this.slashing, speed, side: hand.side, grab: hand.grab, pinch: hand.pinch },
      hands: hands.length,
    };
  }

  /** The same hand stays in charge while it is seen; otherwise the chosen side, or the first hand. */
  private pickHand(hands: LeapHand[]): LeapHand | null {
    const wanted = this.options.hand === "auto" ? hands : hands.filter((hand) => hand.side === this.options.hand);
    const kept = wanted.find((hand) => hand.id === this.handId);
    if (kept) return kept;
    const next = wanted.find((hand) => hand.side === "right") ?? wanted[0] ?? null;
    if (next && this.handId !== null) this.resetMotion();
    this.handId = next?.id ?? null;
    return next;
  }

  private endSlash(events: SensorEvent[], now: number, at: { x: number; y: number }) {
    this.slashing = false;
    this.slowSince = null;
    this.cooldownUntil = now + this.options.tuning.slashCooldownMs;
    events.push({ name: BLADE_EVENT_NAME, detail: { phase: "end", x: at.x, y: at.y } });
  }

  private release(events: SensorEvent[]) {
    const at = this.lastPoint ?? { x: 0, y: 0 };
    if (this.slashing) {
      this.slashing = false;
      events.push({ name: BLADE_EVENT_NAME, detail: { phase: "end", x: at.x, y: at.y } });
    }
    if (this.fist) {
      this.fist = false;
      events.push({ name: HAND_EVENT_NAME, detail: { phase: "open", x: at.x, y: at.y } });
    }
    this.handId = null;
    this.resetMotion();
  }

  private resetMotion() {
    this.smooth = null;
    this.lastPoint = null;
    this.closedSince = null;
    this.openSince = null;
  }
}
