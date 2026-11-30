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

async function dragTo(page: Page, name: RegExp, target: { x: number; y: number }) {
  const box = (await page.getByRole("img", { name }).first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.mouse.up();
}

test("the tokens explode into Query and Key halves; dragging two to the middle shows how well they fit", async ({ page }) => {
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  await expect(page.locator(".qk-piece.is-q")).toHaveCount(7);
  await expect(page.locator(".qk-piece.is-k")).toHaveCount(7);
  await expect(page.getByRole("button", { name: "看全部的配對" })).toBeDisabled();
  const field = (await page.locator(".gravity-field").boundingBox())!;
  const middle = { x: field.x + field.width / 2, y: field.y + field.height * 0.46 };

  // A loose fit: 人's Query with ？'s Key.
  await page.waitForTimeout(1000); // the halves fly out
  await dragTo(page, /^人 的 Query/u, middle);
  await expect(page.locator(".qk-piece.is-q.is-seated")).toHaveCount(1);
  await dragTo(page, /^？ 的 Key/u, middle);
  await expect(page.locator(".qk-result")).toContainText("卡不進去");
  await expect(shell).toHaveAttribute("data-gravity-pairs", "t02>t07");
  await expect(page.locator(".qk-result")).toHaveCount(0, { timeout: 4_000 });

  // Dropped outside the middle: nothing happens.
  await dragTo(page, /^想念 的 Query/u, { x: field.x + field.width * 0.15, y: middle.y });
  await expect(page.locator(".qk-piece.is-seated")).toHaveCount(0);

  // The best fit for the second 人 is 想念: it reads as 被想念的人.
  const people = page.getByRole("img", { name: /^人 的 Query/u });
  await expect(people).toHaveCount(2);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page.locator(".qk-result")).toContainText("完美契合");
  await expect(page.locator(".qk-result")).toContainText("被想念的人");
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);
  await expect(shell).toHaveAttribute("data-gravity-perfect", "1");
});

test("the keyboard path plays the whole station: three perfect fits, every pair at once, the next token", async ({ page }) => {
  const shell = await openStation(page);
  await playStarGravity(page);
  await expect(page.locator(".gravity-shell")).not.toContainText("理解");
  await expect(page.getByRole("img", { name: /候選字 想念，機率 41%（抽中）/u })).toBeVisible();
  await expect(page.locator(".focus-star")).toHaveCount(7); // nothing merged
  await expect(page.locator(".system-line")).toHaveText(/人看的是意思。模型看的是引力。/u);
  await expect(shell).toHaveAttribute("data-gravity-reading", "被想念的人");
  await expect(page.getByRole("button", { name: "帶著「想念」去站 3" })).toBeEnabled();
});

test("left alone for 15 seconds, the station demonstrates itself", async ({ page }) => {
  test.setTimeout(60_000);
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-perfect", "1", { timeout: 20_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone", { timeout: 12_000 });
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
});
