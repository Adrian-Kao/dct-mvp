/**
 * The window events every input device speaks. The stations already listen for them (TokenizationScene for the
 * blade, StarGravityScene for the hand), so a new sensor only has to turn its data into these.
 */
export const BLADE_EVENT_NAME = "before-the-answer:blade";
export const HAND_EVENT_NAME = "before-the-answer:hand";

export type SensorEvent =
  | { name: typeof BLADE_EVENT_NAME; detail: { phase: "start" | "move" | "end"; x: number; y: number } }
  | { name: typeof HAND_EVENT_NAME; detail: { phase: "grab" | "move" | "open"; x: number; y: number } };

export function dispatchSensorEvents(events: SensorEvent[]) {
  events.forEach((event) => window.dispatchEvent(new CustomEvent(event.name, { detail: event.detail })));
}

/** What the on-screen hand cursor shows, whatever the device. */
export interface SensorCursor {
  x: number;
  y: number;
  fist: boolean;
  slashing: boolean;
  /** Hand speed in m/s, shown in the debug panel to help tune the slash threshold. */
  speed: number;
}
