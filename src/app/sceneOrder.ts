/** The five stations of the exhibition, left to right. */
export const sceneOrder = [
  "input",
  "tokenization",
  "vector",
  "generation",
  "output",
] as const;

export type SceneId = (typeof sceneOrder)[number];

export const sceneLabels: Record<SceneId, string> = {
  input: "站 0 · 入口",
  tokenization: "站 1 · 切字",
  vector: "站 2 · 星團引力",
  generation: "站 3 · 生成",
  output: "站 4 · 輸出",
};

export function nextScene(scene: SceneId): SceneId | null {
  const index = sceneOrder.indexOf(scene);
  return sceneOrder[index + 1] ?? null;
}
