import { expect, test, type Page } from "@playwright/test";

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
 * Station 2: every round, wait for the ring to light and hit each lit segment with Space; after the last round,
 * Enter twice for "all at once" and the next token. The rounds are timed, so this takes a while.
 */
export async function playStarGravity(page: Page) {
  test.info().setTimeout(test.info().timeout + 45_000);
  const shell = page.locator(".gravity-shell");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "pulse", { timeout: 6_000 });
  for (let round = 0; round < 7; round += 1) {
    await expect(shell).toHaveAttribute("data-gravity-round", String(round), { timeout: 6_000 });
    await expect(shell).toHaveAttribute("data-gravity-stage", "glow", { timeout: 3_000 });
    const before = (await shell.getAttribute("data-gravity-hits"))!.split(",").filter(Boolean).length;
    await page.keyboard.press("Space");
    await expect(shell).toHaveAttribute("data-gravity-hits", new RegExp(`^([^,]+,){${before}}[^,]+$`, "u"));
  }
  await expect(shell).toHaveAttribute("data-gravity-round", "7", { timeout: 6_000 });
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "predicted");
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 4_000 });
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
