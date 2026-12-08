import { describe, expect, it } from "vitest";
import { LeapInterpreter, LEAP_TUNING, type LeapHand } from "../input/leap";
import { BLADE_EVENT_NAME, HAND_EVENT_NAME } from "../input/sensorEvents";
import { sensorSettings } from "../input/sensorSettings";

const W = 1000;
const H = 800;

function hand(x: number, y: number, extra: Partial<LeapHand> = {}): LeapHand {
  return { id: 1, side: "right", confidence: 1, palm: [x, y, 0], velocity: [0, 0, 0], normal: [0, -1, 0], grab: 0, pinch: 0, visibleMs: 100, ...extra };
}

describe("Leap interpreter", () => {
  it("maps a palm above the middle of the box to the screen centre, and right to right", () => {
    const leap = new LeapInterpreter();
    const centre = leap.step([hand(0, LEAP_TUNING.centerY)], 0, W, H).cursor!;
    expect(centre.x).toBe(500);
    expect(centre.y).toBe(400);
    const right = new LeapInterpreter().step([hand(100, LEAP_TUNING.centerY + 100)], 0, W, H).cursor!;
    expect(right.x).toBeGreaterThan(500);
    expect(right.y).toBeLessThan(400);
    const flipped = new LeapInterpreter({ flip: true }).step([hand(100, LEAP_TUNING.centerY)], 0, W, H).cursor!;
    expect(flipped.x).toBeLessThan(500);
  });

  it("closes a fist only after grab stays high, and opens only after it stays low", () => {
    const leap = new LeapInterpreter();
    const grabs = (events: ReturnType<LeapInterpreter["step"]>["events"]) => events.filter((e) => e.name === HAND_EVENT_NAME && e.detail.phase !== "move").map((e) => e.detail.phase);
    expect(grabs(leap.step([hand(0, 230, { grab: 0.95 })], 0, W, H).events)).toEqual([]);
    expect(grabs(leap.step([hand(0, 230, { grab: 0.95 })], 40, W, H).events)).toEqual([]);
    expect(grabs(leap.step([hand(0, 230, { grab: 0.95 })], 80, W, H).events)).toEqual(["grab"]);
    // Half-open is still held (between fistOff and fistOn).
    expect(grabs(leap.step([hand(0, 230, { grab: 0.6 })], 300, W, H).events)).toEqual([]);
    expect(grabs(leap.step([hand(0, 230, { grab: 0.1 })], 400, W, H).events)).toEqual([]);
    expect(grabs(leap.step([hand(0, 230, { grab: 0.1 })], 520, W, H).events)).toEqual(["open"]);
  });

  it("a fast swing is one slash: start, moves, end, then a cooldown", () => {
    const leap = new LeapInterpreter();
    const blade = (events: ReturnType<LeapInterpreter["step"]>["events"]) => events.filter((e) => e.name === BLADE_EVENT_NAME).map((e) => e.detail.phase);
    leap.step([hand(0, 330)], 0, W, H);
    expect(blade(leap.step([hand(0, 280, { velocity: [0, -1500, 0] })], 16, W, H).events)).toEqual(["start", "move"]);
    expect(blade(leap.step([hand(0, 200, { velocity: [0, -1500, 0] })], 32, W, H).events)).toEqual(["move"]);
    expect(blade(leap.step([hand(0, 190, { velocity: [0, -100, 0] })], 48, W, H).events)).toEqual(["move"]);
    expect(blade(leap.step([hand(0, 190, { velocity: [0, -100, 0] })], 160, W, H).events)).toEqual(["move", "end"]);
    // Pulling the hand back up right away is not a second slash.
    expect(blade(leap.step([hand(0, 260, { velocity: [0, 1500, 0] })], 200, W, H).events)).toEqual([]);
    expect(blade(leap.step([hand(0, 300, { velocity: [0, 1500, 0] })], 700, W, H).events)).toEqual(["start", "move"]);
  });

  it("depth alone never slashes", () => {
    const leap = new LeapInterpreter();
    const events = leap.step([hand(0, 230, { velocity: [0, 0, 3000] })], 0, W, H).events;
    expect(events.some((e) => e.name === BLADE_EVENT_NAME)).toBe(false);
  });

  it("lets go of a fist when the hand leaves", () => {
    const leap = new LeapInterpreter();
    leap.step([hand(0, 230, { grab: 1 })], 0, W, H);
    leap.step([hand(0, 230, { grab: 1 })], 100, W, H);
    const gone = leap.step([], 120, W, H);
    expect(gone.cursor).toBeNull();
    expect(gone.events.map((e) => e.detail.phase)).toEqual(["open"]);
  });

  it("can be told to follow only the left hand", () => {
    const leap = new LeapInterpreter({ hand: "left" });
    const step = leap.step([hand(50, 230), hand(-50, 230, { id: 2, side: "left" })], 0, W, H);
    expect(step.cursor?.side).toBe("left");
  });
});

describe("sensor settings", () => {
  it("is off unless the address asks for it", () => {
    expect(sensorSettings("")).toBeNull();
    expect(sensorSettings("?renderer=2d")).toBeNull();
  });
  it("reads the device, ports, hand and flip", () => {
    expect(sensorSettings("?input=leap")).toMatchObject({ source: "leap", leapUrl: "ws://127.0.0.1:8282", kinectUrl: "ws://127.0.0.1:8181", hand: "auto", flip: false });
    expect(sensorSettings("?input=mouse")?.source).toBe("mouse");
    expect(sensorSettings("?kinect=8199")).toMatchObject({ source: "kinect", kinectUrl: "ws://127.0.0.1:8199" });
    expect(sensorSettings("?leap&leapPort=9000&hand=left&flip=1")).toMatchObject({ source: "leap", leapUrl: "ws://127.0.0.1:9000", hand: "left", flip: true });
    expect(sensorSettings("?input=nonsense")?.source).toBe("mouse");
  });
});
