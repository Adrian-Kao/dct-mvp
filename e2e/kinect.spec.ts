import { spawn, type ChildProcess } from "node:child_process";
import { expect, test } from "@playwright/test";

// Runs the fake bridge (scripts/kinect-sim.mjs) and checks the page reads it: status line, hand cursor,
// fist and slash detection, and the K skeleton panel.
const PORT = 8199;
let sim: ChildProcess;

test.beforeAll(async () => {
  sim = spawn(process.execPath, ["scripts/kinect-sim.mjs", String(PORT)], { stdio: "pipe" });
  await new Promise<void>((resolve) => sim.stdout!.once("data", () => resolve()));
});
test.afterAll(() => { sim.kill(); });

test("the page follows the Kinect bridge: cursor, fist, slash", async ({ page }) => {
  await page.goto(`/?renderer=2d&kinect=${PORT}`);
  const status = page.locator(".kinect-status");
  await expect(status).toContainText("1 人");
  await expect(page.locator(".kinect-cursor")).toBeVisible();
  await expect(page.locator(".kinect-cursor.is-fist")).toBeVisible({ timeout: 8_000 });
  await expect(status).toContainText("握拳");
  await expect(page.locator(".kinect-cursor.is-slashing")).toBeVisible({ timeout: 8_000 });
  await page.keyboard.press("k");
  await expect(page.locator(".kinect-debug canvas")).toBeVisible();
});

test("without a bridge the page says what to start", async ({ page }) => {
  await page.goto("/?renderer=2d&kinect=8198");
  await expect(page.locator(".kinect-status")).toContainText("連不到橋接程式");
});

test("without ?kinect nothing Kinect-related shows", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await expect(page.locator(".kinect-layer")).toHaveCount(0);
});

test("a Kinect fist holds the magnet in station 2", async ({ page }) => {
  await page.goto(`/?renderer=2d&kinect=${PORT}`);
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("場景").selectOption("vector");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await page.keyboard.press("d");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const shell = page.locator(".gravity-shell");
  await expect(shell).toHaveAttribute("data-gravity-phase", "magnet");
  await expect(shell).toHaveAttribute("data-gravity-holding", "true", { timeout: 8_000 });
  await page.keyboard.press("k");
  await page.screenshot({ path: "test-results/kinect-station2.png" });
});
