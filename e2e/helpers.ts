import { expect, type Page } from "@playwright/test";

/** Station 1: swing the keyboard "blade" until the sentence is cut into all its tokens. */
export async function sliceSentence(page: Page) {
  const shell = page.locator(".tokenization-shell");
  await expect(shell).toBeVisible();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  for (let swing = 0; swing < 6; swing += 1) {
    await page.keyboard.press("Space");
    await expect(shell).toHaveAttribute("data-slice-cuts", String(swing + 1));
  }
  await expect(shell).toHaveAttribute("data-slice-complete", "true");
}

/**
 * Station 2 by keyboard: Space holds the magnet (wait for its neighbours), ↑ turns the knob, three tokens;
 * Enter 拉遠, Enter 進入注意力; ← → Space pour energy into 想念 and 一個; Enter 注入; then it runs by itself.
 */
export async function playStarGravity(page: Page) {
  const shell = page.locator(".gravity-shell");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "magnet");
  await page.keyboard.press("Space");
  await expect(shell).toHaveAttribute("data-gravity-holding", "true");
  for (const visited of ["t04", "t04,t02", "t04,t02,t01"]) {
    await expect(shell).toHaveAttribute("data-gravity-visited", visited, { timeout: 6_000 });
    if (visited.length < 11) await page.keyboard.press("ArrowUp");
  }
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "galaxy");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "focus");
  await pourInto(page, 3, 1100); // cursor 0 → 為什麼, 1 人, 2 會, 3 想念
  await pourInto(page, 1, 800); // → 一個
  await expect(shell).toHaveAttribute("data-gravity-reading", "心裡那一個、被想念的人");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "injected");
  await expect(page.locator(".focus-compare")).toBeVisible({ timeout: 4_000 });
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "predicted");
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 4_000 });
}

/** Move the energy cursor `steps` to the right, then hold Space for `ms`. */
export async function pourInto(page: Page, steps: number, ms: number) {
  for (let step = 0; step < steps; step += 1) await page.keyboard.press("ArrowRight");
  await page.keyboard.down("Space");
  await page.waitForTimeout(ms);
  await page.keyboard.up("Space");
}

/** Station 4: type a question, drop the marble, see it handed on. */
export async function handOnQuestion(page: Page, question: string) {
  const shell = page.locator(".output-shell");
  await page.getByRole("button", { name: "繼續" }).click();
  await page.getByRole("button", { name: "繼續" }).click();
  await expect(shell).toHaveAttribute("data-output-stage", "ask");
  await page.getByLabel("你真心想問的問題").fill(question);
  await page.getByRole("button", { name: "把彈珠投入投入孔" }).click();
  await expect(shell).toHaveAttribute("data-output-sent", "true");
}
