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
 * Station 2 by keyboard: ↑ ↓ choose a Query, ← → choose a Key, Space pairs them; three perfect fits
 * (人←想念, 一個←人, 會←人), then Enter twice for the reveal and the next token.
 */
export async function playStarGravity(page: Page) {
  const shell = page.locator(".gravity-shell");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  // Both sides are ordered t07, t01, t04, t02, t06, t03, t05; the Query cursor starts at 0, the Key cursor at 1.
  await pairByKeys(page, 4, 1); // 人(t06) ← 想念(t04)
  await expect(shell).toHaveAttribute("data-gravity-perfect", "1", { timeout: 4_000 });
  await pairByKeys(page, 2, 2); // 一個(t05) ← 人(t06)
  await expect(shell).toHaveAttribute("data-gravity-perfect", "2", { timeout: 4_000 });
  await pairByKeys(page, -1, -1); // 會(t03) ← 人(t02)
  await expect(shell).toHaveAttribute("data-gravity-perfect", "3", { timeout: 4_000 });
  await expect(page.locator(".qk-result")).toHaveCount(0, { timeout: 4_000 });
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "predicted");
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 4_000 });
}

/** Move the Query cursor by `q` and the Key cursor by `k`, wait for the last pair to clear, then pair. */
export async function pairByKeys(page: Page, q: number, k: number) {
  await expect(page.locator(".qk-result")).toHaveCount(0, { timeout: 4_000 });
  for (let step = 0; step < Math.abs(q); step += 1) await page.keyboard.press(q > 0 ? "ArrowDown" : "ArrowUp");
  for (let step = 0; step < Math.abs(k); step += 1) await page.keyboard.press(k > 0 ? "ArrowRight" : "ArrowLeft");
  await page.keyboard.press("Space");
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
