import { expect, test } from "@playwright/test";

/** A fake speech engine: records what is said and finishes each sentence after 150 ms. */
async function fakeSpeech(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { __said: string[] }).__said = said;
    class FakeUtterance { text: string; lang = ""; rate = 1; volume = 1; voice: unknown = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(text: string) { this.text = text; } }
    const engine = {
      speak(utterance: FakeUtterance) { said.push(utterance.text); setTimeout(() => utterance.onend?.(), 150); },
      cancel() {},
      getVoices: () => [{ name: "Fake 台灣", lang: "zh-TW", localService: true }],
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { value: engine });
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = FakeUtterance;
  });
}

test("the voice guide reads each station's intro, and the card waits for it before the station starts", async ({ page }) => {
  await fakeSpeech(page);
  await page.goto("/?renderer=2d&cards=on&voice=on");
  const card = page.locator(".station-card");
  await expect(card).toHaveAttribute("data-station-card", "intro", { timeout: 6_000 });
  await expect(card).toHaveClass(/is-voiced/u);
  // No recorded clips in the repo: every sentence falls back to text-to-speech, in order.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __said: string[] }).__said.length), { timeout: 15_000 }).toBeGreaterThan(6);
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  expect(said[0]).toBe("每一天，有無數個問題被送出。");
  expect(said).toContain("準備好了，就打開它。");
  expect(said.join("")).not.toContain("你");

  // The presenter tools can switch the voice off.
  await page.keyboard.press("d");
  await page.getByLabel("播放語音").uncheck();
  await expect(page.getByText(/Fake 台灣/u)).toBeVisible();
});
