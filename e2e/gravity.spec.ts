import { expect, test, type Page } from "@playwright/test";
import { playStarGravity } from "./helpers";

async function openStation(page: Page) {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption("vector");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  return page.locator(".gravity-shell");
}

/** Click the middle of a ring segment. */
async function hitSegment(page: Page, name: RegExp) {
  const box = (await page.getByRole("button", { name }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("one token at a time in the middle; the lit ring segments are answer words; a hit on a lit one scores", async ({ page }) => {
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-phase", "pulse", { timeout: 6_000 });
  await expect(page.locator(".pulse-seg")).toHaveCount(8);
  await expect(page.getByRole("button", { name: "全部一起亮" })).toBeDisabled();
  await expect(page.locator(".pulse-token")).toHaveText("為什麼");
  await expect(shell).toHaveAttribute("data-gravity-stage", "glow", { timeout: 2_000 });
  await expect(page.getByRole("button", { name: /^外圈 \d：因為（發光）$/u })).toBeVisible();

  await hitSegment(page, /^外圈 \d：想念$/u); // not lit for 為什麼
  await expect(shell).toHaveAttribute("data-gravity-misses", "1");
  await hitSegment(page, /^外圈 \d：因為（發光）$/u);
  await expect(shell).toHaveAttribute("data-gravity-hits", "t01:因為");
  await expect(page.getByRole("button", { name: /因為（發光，已拍中）/u })).toBeVisible();
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);

  // The next token drops in by itself; the round log keeps what each token lit.
  await expect(page.locator(".pulse-token")).toHaveText("人", { timeout: 3_000 });
  await expect(page.locator(".pulse-log li")).toHaveCount(1);
  await page.keyboard.press("Digit1");
});

test("the two 人 light different segments", async ({ page }) => {
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-round", "1", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-stage", "glow", { timeout: 2_000 });
  const first = await page.locator(".pulse-seg.is-lit").allTextContents();
  await expect(shell).toHaveAttribute("data-gravity-round", "5", { timeout: 8_000 });
  await expect(shell).toHaveAttribute("data-gravity-stage", "glow", { timeout: 2_000 });
  const second = await page.locator(".pulse-seg.is-lit").allTextContents();
  expect(second).not.toEqual(first);
  await expect(page.locator(".interaction-hint")).toContainText("這次亮的不一樣");
});

test("all the rounds, then everything at once, then the next token", async ({ page }) => {
  const shell = await openStation(page);
  await playStarGravity(page);
  await expect(page.getByRole("img", { name: /候選字 想念，機率 41%（抽中）/u })).toBeVisible();
  await expect(page.locator(".focus-star")).toHaveCount(7); // nothing merged
  await expect(page.locator(".system-line")).toHaveText(/人看的是意思。模型看的是引力。/u);
  await expect(shell).toHaveAttribute("data-gravity-reading", "被想念的人");
  await expect(page.getByRole("button", { name: "帶著「想念」去站 3" })).toBeEnabled();
});

test("left alone, the station demonstrates itself", async ({ page }) => {
  test.setTimeout(60_000);
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-round", "7", { timeout: 15_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone", { timeout: 20_000 });
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
});
