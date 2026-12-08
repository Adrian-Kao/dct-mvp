import { expect, test, type Page } from "@playwright/test";
import { dragWordTo, playStarGravity } from "./helpers";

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

test("the tokens explode into puzzle pieces: words on the left, synonyms on the right; only a synonym fits", async ({ page }) => {
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  await expect(page.locator(".qk-piece.is-q")).toHaveCount(5);
  await expect(page.locator(".qk-piece.is-k")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "回到句子裡" })).toBeDisabled();
  await page.waitForTimeout(1000); // the pieces fly out

  // 想念 on 人類: too far apart.
  await dragWordTo(page, "想念", "人類");
  await expect(page.locator(".qk-miss")).toBeVisible();
  await expect(page.locator(".interaction-hint")).toContainText("拼不起來");
  await expect(shell).toHaveAttribute("data-gravity-tries", "1");
  await expect(shell).toHaveAttribute("data-gravity-matched", "");

  // 想念 on 思念: they snap together in the middle.
  await dragWordTo(page, "想念", "思念");
  await expect(shell).toHaveAttribute("data-gravity-matched", "t04");
  await expect(page.getByRole("img", { name: "想念（切出來的字），已拼好" })).toBeVisible();
  await expect(page.locator(".qk-sim")).toContainText("0.91");
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);
});

test("the keyboard fits a word too: ↑ ↓ choose a word, ← → a synonym, Space", async ({ page }) => {
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  for (let right = 0; right < 5; right += 1) {
    await page.keyboard.press("Space");
    if ((await shell.getAttribute("data-gravity-matched")) === "t01") break;
    await page.keyboard.press("ArrowRight");
  }
  await expect(shell).toHaveAttribute("data-gravity-matched", "t01");
});

test("fitting every word, then the attention in the sentence, then the next token", async ({ page }) => {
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
  await expect(shell).toHaveAttribute("data-gravity-matched", /t01/u, { timeout: 20_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone", { timeout: 12_000 });
  await expect(page.locator(".focus-reading")).toHaveText("讀成：被想念的人");
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
});
