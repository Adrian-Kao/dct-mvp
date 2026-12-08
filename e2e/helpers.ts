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

/** The words on the left and their synonyms on the right, in the default question. */
export const SYNONYMS: Array<[string, string]> = [["為什麼", "為何"], ["人", "人類"], ["會", "能夠"], ["想念", "思念"], ["一個", "某個"]];

/** Drag a cut word onto a synonym with the mouse. */
export async function dragWordTo(page: Page, word: string, synonym: string) {
  const from = (await page.getByRole("img", { name: `${word}（切出來的字）`, exact: true }).boundingBox())!;
  const to = (await page.getByRole("img", { name: `${synonym}（同義詞）`, exact: true }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
}

/** Station 2: fit every word to its synonym by mouse, then Enter twice for the attention reveal and the next token. */
export async function playStarGravity(page: Page) {
  const shell = page.locator(".gravity-shell");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "pair", { timeout: 6_000 });
  await page.waitForTimeout(1000); // the pieces fly out of the burst
  for (const [index, [word, synonym]] of SYNONYMS.entries()) {
    await dragWordTo(page, word, synonym);
    await expect(page.locator(".qk-piece.is-q.is-seated")).toHaveCount(index + 1, { timeout: 4_000 });
  }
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
