import { spawn, type ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { SYNONYMS } from "./helpers";

// Runs the fake bridges (scripts/kinect-sim.mjs, scripts/leap-sim.mjs) and checks the switchable sensor layer:
// status line, hand cursor, fist and slash detection, the debug panel, switching devices with I, and that a
// Leap hand really plays 星團引力 and swings the blade in 切西瓜.
const KINECT_PORT = 8199;
const LEAP_PORT = 8299;
let kinect: ChildProcess;
let leap: ChildProcess;

const startSim = async (script: string, port: number) => {
  const child = spawn(process.execPath, [script, String(port)], { stdio: "pipe" });
  await new Promise<void>((resolve) => child.stdout!.once("data", () => resolve()));
  return child;
};
/** Puts the fake Leap hand at screen pixel (px, py) of a 1366 × 768 page, using the default cursor box. */
const leapHand = (px: number, py: number, grab = 0) => {
  const x = (px / 1366 - 0.5) * 300;
  const y = 230 - (py / 768 - 0.5) * 220;
  leap.stdin!.write(`${JSON.stringify({ x, y, grab })}\n`);
};

test.beforeAll(async () => {
  kinect = await startSim("scripts/kinect-sim.mjs", KINECT_PORT);
  leap = await startSim("scripts/leap-sim.mjs", LEAP_PORT);
});
test.afterAll(() => { kinect.kill(); leap.kill(); });
test.beforeEach(() => { leap.stdin!.write(`${JSON.stringify({ auto: true })}\n`); });

test("without ?input the page has no sensor layer", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await expect(page.locator(".sensor-layer")).toHaveCount(0);
});

test("Kinect: cursor, fist, slash, skeleton panel", async ({ page }) => {
  await page.goto(`/?renderer=2d&input=kinect&kinectPort=${KINECT_PORT}`);
  const status = page.locator(".sensor-status");
  await expect(status).toContainText("1 人");
  await expect(page.locator(".sensor-cursor")).toBeVisible();
  await expect(page.locator(".sensor-cursor.is-fist")).toBeVisible({ timeout: 8_000 });
  await expect(page.locator(".sensor-cursor.is-slashing")).toBeVisible({ timeout: 8_000 });
  await expect(status).not.toContainText("揮刀 0");
  await page.keyboard.press("k");
  await expect(page.locator(".sensor-debug canvas")).toBeVisible();
});

test("Leap Motion: cursor, fist, slash, panel", async ({ page }) => {
  await page.goto(`/?renderer=2d&input=leap&leapPort=${LEAP_PORT}`);
  const status = page.locator(".sensor-status");
  await expect(status).toContainText("1 隻手");
  await expect(page.locator(".sensor-cursor")).toBeVisible();
  await expect(page.locator(".sensor-cursor.is-fist")).toBeVisible({ timeout: 8_000 });
  await expect(page.locator(".sensor-cursor.is-slashing")).toBeVisible({ timeout: 8_000 });
  await expect(status).not.toContainText("揮刀 0");
  await expect(status).not.toContainText("抓取 0");
  await page.keyboard.press("k");
  await expect(page.locator(".sensor-debug canvas")).toBeVisible();
});

test("I switches mouse → Kinect → Leap Motion and the address remembers it", async ({ page }) => {
  await page.goto(`/?renderer=2d&input=mouse&kinectPort=${KINECT_PORT}&leapPort=${LEAP_PORT}`);
  const layer = page.locator(".sensor-layer");
  await expect(layer).toHaveAttribute("data-sensor-source", "mouse");
  await expect(page.locator(".sensor-cursor")).toHaveCount(0);
  await page.keyboard.press("i");
  await expect(layer).toHaveAttribute("data-sensor-source", "kinect");
  await expect(page.locator(".sensor-status")).toContainText("1 人");
  await page.keyboard.press("i");
  await expect(layer).toHaveAttribute("data-sensor-source", "leap");
  await expect(page.locator(".sensor-status")).toContainText("1 隻手");
  expect(page.url()).toContain("input=leap");
});

test("without a bridge the page says what to start", async ({ page }) => {
  await page.goto("/?renderer=2d&input=kinect&kinectPort=8198");
  await expect(page.locator(".sensor-status")).toContainText("連不到橋接程式");
  await page.goto("/?renderer=2d&input=leap&leapPort=8298");
  await expect(page.locator(".sensor-status")).toContainText("連不到橋接程式");
});

async function jumpTo(page: Page, scene: string, reduced = true) {
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  if (reduced) await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption(scene);
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await page.keyboard.press("d");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
}

const centre = async (page: Page, name: string) => {
  const box = (await page.getByRole("img", { name, exact: true }).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("星團引力 with a Leap hand: close the fist on a word, carry it to its synonym, open", async ({ page }) => {
  leapHand(683, 384);
  await page.goto(`/?renderer=2d&input=leap&leapPort=${LEAP_PORT}`);
  await jumpTo(page, "vector");
  const shell = page.locator(".gravity-shell");
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  await page.waitForTimeout(1000); // the pieces fly out
  const [word, synonym] = SYNONYMS[3];
  const from = await centre(page, `${word}（切出來的字）`);
  const to = await centre(page, `${synonym}（同義詞）`);
  leapHand(from.x, from.y);
  await page.waitForTimeout(400);
  leapHand(from.x, from.y, 1);
  await expect(page.locator(".qk-piece.is-dragging")).toHaveCount(1);
  for (let k = 1; k <= 10; k += 1) {
    leapHand(from.x + ((to.x - from.x) * k) / 10, from.y + ((to.y - from.y) * k) / 10, 1);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(400);
  leapHand(to.x, to.y, 0);
  await expect(page.locator(".qk-piece.is-q.is-seated")).toHaveCount(1, { timeout: 4_000 });
});

test("切西瓜 with a Leap hand: a fast swing swings the blade through the sentence", async ({ page }) => {
  leapHand(683, 200);
  await page.goto(`/?renderer=2d&input=leap&leapPort=${LEAP_PORT}`);
  await jumpTo(page, "tokenization");
  const sentence = (await page.locator(".slice-sentence").boundingBox())!;
  const x = sentence.x + sentence.width / 2;
  const top = Math.max(10, sentence.y - 250);
  const bottom = Math.min(758, sentence.y + sentence.height + 250);
  leapHand(x, top);
  await page.waitForTimeout(500);
  // Straight down through the sentence in about 0.15 s (some 15 cm of real hand travel: a brisk swing).
  for (let k = 1; k <= 6; k += 1) {
    leapHand(x, top + ((bottom - top) * k) / 6);
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(400);
  // The blade reached the game: a cut or a bounce, never a whiff or nothing.
  await expect(page.locator(".sensor-status")).not.toContainText("揮刀 0");
  await expect(page.locator(".slice-console [role='status']")).toContainText(/切中|同一塊|字中間|方向不對/);
});
