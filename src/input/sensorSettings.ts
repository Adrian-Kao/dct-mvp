/**
 * Which input drives the hand cursor, read from the address bar. Mouse and keyboard always work as well.
 *
 *   ?input=kinect | ?input=leap | ?input=mouse     pick a device (press I on the page to switch)
 *   ?kinect / ?kinect=8181, ?leap / ?leap=8282     the same, older spelling, with a bridge port
 *   ?kinectPort=8181 &leapPort=8282                bridge ports
 *   ?hand=left|right                               only follow that hand (default: automatic)
 *   ?flip=1                                        mirror left / right if the cursor moves the wrong way
 *
 * With none of input / kinect / leap in the address the sensor layer is off and the page is exactly as before.
 */
export type InputSource = "mouse" | "kinect" | "leap";
export const INPUT_SOURCES: InputSource[] = ["mouse", "kinect", "leap"];
export const SOURCE_LABEL: Record<InputSource, string> = { mouse: "滑鼠", kinect: "Kinect", leap: "Leap Motion" };

export interface SensorSettings {
  source: InputSource;
  kinectUrl: string;
  leapUrl: string;
  hand: "left" | "right" | "auto";
  flip: boolean;
}

const port = (value: string | null, fallback: string) => (value && /^\d{2,5}$/.test(value) ? value : fallback);

export function sensorSettings(search = window.location.search): SensorSettings | null {
  const params = new URLSearchParams(search);
  const input = params.get("input");
  const source: InputSource | null = INPUT_SOURCES.includes(input as InputSource)
    ? (input as InputSource)
    : params.has("kinect") ? "kinect" : params.has("leap") ? "leap" : params.has("input") ? "mouse" : null;
  if (!source) return null;
  const hand = params.get("hand") ?? params.get("kinectHand");
  return {
    source,
    kinectUrl: `ws://127.0.0.1:${port(params.get("kinectPort") ?? params.get("kinect"), "8181")}`,
    leapUrl: `ws://127.0.0.1:${port(params.get("leapPort") ?? params.get("leap"), "8282")}`,
    hand: hand === "left" || hand === "right" ? hand : "auto",
    flip: (params.get("flip") ?? params.get("kinectFlip")) === "1",
  };
}

/** Keep the chosen source in the address bar so a reload stays on it. */
export function rememberSource(source: InputSource) {
  const url = new URL(window.location.href);
  for (const [name, portKey] of [["kinect", "kinectPort"], ["leap", "leapPort"]]) {
    const value = url.searchParams.get(name);
    if (value && /^\d{2,5}$/.test(value) && !url.searchParams.has(portKey)) url.searchParams.set(portKey, value);
    url.searchParams.delete(name);
  }
  url.searchParams.set("input", source);
  window.history.replaceState(window.history.state, "", url);
}
