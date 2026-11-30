import { describe, expect, it } from "vitest";
import { BLADE_EVENT_NAME, HAND_EVENT_NAME, KinectInterpreter, kinectSettings, type KinectBody, type KinectHandState } from "../input/kinect";
import { BLADE_EVENT } from "../scenes/TokenizationScene";
import { HAND_EVENT } from "../scenes/StarGravityScene";

const J = (x: number, y: number, z: number): [number, number, number, number] => [x, y, z, 2];

function body(hand: { x: number; y: number; z?: number }, state: KinectHandState = "Open", id = "1", spineZ = 2): KinectBody {
  return {
    id,
    handLeft: "Open", handLeftConfidence: "High",
    handRight: state, handRightConfidence: "High",
    joints: {
      SpineBase: J(0, -0.1, spineZ), SpineShoulder: J(0, 0.42, spineZ),
      ShoulderLeft: J(-0.18, 0.4, spineZ), ShoulderRight: J(0.18, 0.4, spineZ),
      HandLeft: J(-0.27, -0.1, spineZ), HandRight: J(hand.x, hand.y, hand.z ?? spineZ - 0.4),
    },
  };
}

const W = 1000;
const H = 800;

describe("Kinect interpreter", () => {
  it("uses the same event names as the stations", () => {
    expect(BLADE_EVENT_NAME).toBe(BLADE_EVENT);
    expect(HAND_EVENT_NAME).toBe(HAND_EVENT);
  });

  it("maps a hand in front of its shoulder to the screen centre, and the visitor's right to screen right", () => {
    const k = new KinectInterpreter({ hand: "right" });
    const centre = k.step([body({ x: 0.18, y: 0.28 })], 0, W, H).cursor!;
    expect(centre.x).toBe(500);
    expect(centre.y).toBe(400);
    const right = new KinectInterpreter({ hand: "right" }).step([body({ x: 0.5, y: 0.28 })], 0, W, H).cursor!;
    expect(right.x).toBeGreaterThan(800);
    const flipped = new KinectInterpreter({ hand: "right", flip: true }).step([body({ x: 0.5, y: 0.28 })], 0, W, H).cursor!;
    expect(flipped.x).toBeLessThan(200);
  });

  it("grabs after a few closed frames and lets go after a few open ones", () => {
    const k = new KinectInterpreter({ hand: "right" });
    const phases = (state: KinectHandState, at: number) =>
      k.step([body({ x: 0.18, y: 0.28 }, state)], at, W, H).events.filter((e) => e.name === HAND_EVENT_NAME && e.detail.phase !== "move").map((e) => e.detail.phase);
    expect(phases("Closed", 0)).toEqual([]);
    expect(phases("Closed", 33)).toEqual([]);
    expect(phases("Closed", 66)).toEqual(["grab"]);
    expect(phases("Lasso", 99)).toEqual([]); // lasso keeps the fist
    expect(phases("Open", 132)).toEqual([]);
    expect(phases("Open", 165)).toEqual([]);
    expect(phases("Open", 198)).toEqual([]);
    expect(phases("Open", 231)).toEqual(["open"]);
  });

  it("a fast swing becomes one blade stroke; pulling the hand back right after is ignored", () => {
    const k = new KinectInterpreter({ hand: "right" });
    const blade = (y: number, at: number) =>
      k.step([body({ x: 0.18, y })], at, W, H).events.filter((e) => e.name === BLADE_EVENT_NAME).map((e) => e.detail.phase);
    expect(blade(0.6, 0)).toEqual([]);
    expect(blade(0.5, 33)).toEqual(["start", "move"]); // 3 m/s down
    expect(blade(0.4, 66)).toEqual(["move"]);
    expect(blade(0.3, 99)).toEqual(["move"]);
    expect(blade(0.3, 132)).toEqual(["move"]); // stopped
    expect(blade(0.3, 165)).toEqual(["move"]);
    expect(blade(0.3, 198)).toEqual(["move"]);
    expect(blade(0.3, 264)).toEqual(["move", "end"]);
    expect(blade(0.4, 297)).toEqual([]); // the hand swings back up: cooldown
    expect(blade(0.5, 330)).toEqual([]);
  });

  it("does not slash when the hand hangs by the body", () => {
    const k = new KinectInterpreter({ hand: "right" });
    k.step([body({ x: 0.18, y: 0.6, z: 2 })], 0, W, H);
    const events = k.step([body({ x: 0.18, y: 0.4, z: 2 })], 33, W, H).events;
    expect(events.some((e) => e.name === BLADE_EVENT_NAME)).toBe(false);
  });

  it("follows the nearest person and stays with them while they are tracked", () => {
    const k = new KinectInterpreter();
    const near = body({ x: 0.18, y: 0.28 }, "Open", "near", 1.8);
    const far = body({ x: 0.18, y: 0.28 }, "Open", "far", 2.5);
    expect(k.step([far, near], 0, W, H).body?.id).toBe("near");
    const closer = body({ x: 0.18, y: 0.28 }, "Open", "far", 1.2);
    expect(k.step([closer, near], 33, W, H).body?.id).toBe("near");
    expect(k.step([closer], 66, W, H).body?.id).toBe("far");
  });

  it("lets go of a fist when the visitor walks away", () => {
    const k = new KinectInterpreter({ hand: "right" });
    for (let i = 0; i < 3; i += 1) k.step([body({ x: 0.18, y: 0.28 }, "Closed")], i * 33, W, H);
    const events = k.step([], 120, W, H).events;
    expect(events).toEqual([expect.objectContaining({ name: HAND_EVENT_NAME, detail: expect.objectContaining({ phase: "open" }) })]);
  });

  it("reads the URL switches", () => {
    expect(kinectSettings("")).toBeNull();
    expect(kinectSettings("?kinect")).toEqual({ url: "ws://127.0.0.1:8181", hand: "auto", flip: false });
    expect(kinectSettings("?kinect=8282&kinectHand=left&kinectFlip=1")).toEqual({ url: "ws://127.0.0.1:8282", hand: "left", flip: true });
  });
});
