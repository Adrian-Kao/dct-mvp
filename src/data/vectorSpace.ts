import type { ScenarioFixture, Vec3 } from "./scenarioTypes";

export interface ProjectedPoint {
  /** Screen position in the range roughly -1..1, centre is 0. */
  x: number;
  y: number;
  /** Larger is closer to the viewer. */
  depth: number;
  scale: number;
}

const CAMERA_DISTANCE = 7;

/** Rotate a point around the vertical axis (the slowly turning star cluster) and project it with perspective. */
export function project(position: Vec3, angle: number): ProjectedPoint {
  const [x, y, z] = position;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rx = x * cos + z * sin;
  const rz = -x * sin + z * cos;
  const scale = CAMERA_DISTANCE / (CAMERA_DISTANCE - rz);
  return { x: (rx * scale) / 4, y: (-y * scale) / 3, depth: rz, scale };
}

export interface Neighbor {
  text: string;
  position: Vec3;
  distance: number;
}

export function nearestWords(scenario: ScenarioFixture, tokenId: string, count = scenario.vectorSpace.neighborCount): Neighbor[] {
  const origin = scenario.vectorSpace.tokenPositions[tokenId];
  if (!origin) return [];
  return scenario.vectorSpace.words
    .map((word) => ({ ...word, distance: Math.hypot(word.position[0] - origin[0], word.position[1] - origin[1], word.position[2] - origin[2]) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
