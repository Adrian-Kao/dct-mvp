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

/** Station 2: three snake rounds by keyboard (Space grab, Space eat, Enter let go, ↑ knob), then 塌縮 (Enter). */
export async function grabAndCollapse(page: Page) {
  const shell = page.locator(".gravity-shell");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  for (let round = 0; round < 3; round += 1) {
    await expect(shell).toHaveAttribute("data-gravity-phase", "play");
    await page.keyboard.press("Space");
    await expect(shell).toHaveAttribute("data-gravity-chain", /^t\d+$/u);
    await page.keyboard.press("Space");
    await expect(shell).toHaveAttribute("data-gravity-chain", /,/u);
    await page.keyboard.press("Enter");
    await expect(shell).toHaveAttribute("data-gravity-phase", round < 2 ? "await-knob" : "await-collapse", { timeout: 5_000 });
    if (round < 2) await page.keyboard.press("ArrowUp");
  }
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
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
