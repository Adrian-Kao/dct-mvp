import { expect, test } from "@playwright/test";
import { grabAndCollapse, sliceSentence } from "./helpers";

test("complete reduced-motion 2D flow from entrance scan to handing a question on", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByRole("button", { name: "關閉演示工具" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle");
  await expect(page.getByLabel("站 0 · 入口 任務")).toContainText("你就是 AI");
  await expect(page.getByText("站到鏡頭前。")).toBeVisible();
  await expect(page.locator(".progress-band")).not.toHaveClass(/is-lit/u);

  // Station 0: skip the camera, the default face is scanned, then the sealed marble appears.
  await page.getByRole("button", { name: "不掃描、用預設影像" }).click();
  await expect(page.getByText("掃描完成。你現在是一個語言模型。")).toBeVisible({ timeout: 4_000 });
  await expect(page.locator(".model-number")).toContainText("MODEL #");
  await expect(page.locator(".progress-band")).toHaveClass(/is-lit/u);
  const marble = page.getByRole("button", { name: /彈珠 token/u });
  await expect(marble).toBeVisible({ timeout: 4_000 });
  await expect(page.getByText("有人問了一個問題。")).toBeVisible();
  await expect(page.getByText("為什麼人會想念一個人？")).toHaveCount(0); // sealed until station 1
  await marble.click();
  await expect(page.getByText("為什麼人會想念一個人？")).toBeVisible({ timeout: 6_000 });
  await expect(page.locator(".progress-avatar")).toBeVisible();
  await expect(page.locator(".progress-band")).toHaveAttribute("data-progress-station", "tokenization");

  // Station 1: slash the sentence; it only splits at the tokenizer's cut points.
  const toStation2 = page.getByRole("button", { name: /還有 6 刀/u });
  await expect(toStation2).toBeDisabled();
  await sliceSentence(page);
  await expect(page.locator(".token-chip")).toHaveCount(7);
  await expect(page.getByLabel("「想念」→ 編號 117215")).toBeVisible();
  await expect(page.locator(".slice-console")).toContainText("7 個 token。對模型來說，這句話現在是 7 個數字。");
  await page.getByRole("button", { name: "帶著編號前往站 2" }).click();

  // Station 2: star snake, three rounds with the knob between, then 塌縮.
  await expect(page.getByRole("heading", { name: "每個字，都成了一顆星。" })).toBeVisible({ timeout: 6_000 });
  await expect(page.locator(".progress-band")).toHaveAttribute("data-progress-station", "vector");
  await grabAndCollapse(page);
  await expect(page.locator(".new-star")).toContainText("想念 · 人");
  await expect(page.locator(".new-star")).toContainText("能量");
  await expect(page.locator(".mission-learned")).toContainText("引力就換一套");
  await page.getByRole("button", { name: "新星射向站 3" }).click();

  // Station 3: the answer line starts empty and every pump releases one bubble.
  await expect(page.getByRole("heading", { name: "答案不是一次寫好的。" })).toBeVisible({ timeout: 6_000 });
  await expect(page.locator(".generation-shell")).toHaveAttribute("data-pump-appended", "0");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const pump = page.getByRole("button", { name: "壓一下" });
  await pump.click();
  await pump.click();
  // Stopping stops generation.
  await expect(page.locator(".generation-shell")).toHaveAttribute("data-pump-appended", "2", { timeout: 3_000 });
  await page.waitForTimeout(600);
  await expect(page.locator(".generation-shell")).toHaveAttribute("data-pump-appended", "2");
  await expect(page.locator(".answer-line")).toContainText("想念一個");
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  for (let press = 0; press < 50; press += 1) await page.keyboard.press("Space");

  // Station 4: the familiar chat box, then the visitor becomes a user again and hands a question on.
  await expect(page.locator(".chat-window")).toContainText(/想念一個人，是因為/u, { timeout: 10_000 });
  await expect(page.locator(".chat-bubble.is-user")).toContainText("為什麼人會想念一個人？");
  await expect(page.locator(".system-line")).toHaveText(/這個答案由模型生成。但這個問題對提問的人代表什麼，模型不知道。/u);
  await expect(page.locator(".progress-band")).toHaveClass(/is-dimmed/u);
  await page.getByRole("button", { name: "繼續" }).click();
  await expect(page.locator(".system-line")).toHaveText(/現在，換你問了。/u);
  await expect(page.locator(".screen-words")).toContainText("你看見的是記憶、情感與意義。");
  await page.getByRole("button", { name: "繼續" }).click();
  const field = page.getByLabel("你真心想問的問題");
  await field.fill("一二三四五六七八九十一二三四五六七八九十一");
  await expect(page.locator(".ask-field small")).toHaveText("21 / 20");
  await page.getByRole("button", { name: "把彈珠投入投入孔" }).click();
  await expect(page.locator(".output-shell")).toHaveAttribute("data-output-sent", "false");
  await expect(page.locator(".ask-panel [role=status]")).toContainText("最多 20 個字");
  await page.getByRole("button", { name: "長大以後，夢想會消失嗎？" }).click();
  await expect(page.locator(".output-shell")).toHaveAttribute("data-output-sent", "true");
  await expect(page.getByText("你的問題已交給下一個模型。")).toBeVisible();
  await expect(page.locator(".mission-learned")).toContainText("生成答案，不等於理解答案");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("before-the-answer.question-chain") ?? "[]").map((item: { text: string }) => item.text))).toEqual(["長大以後，夢想會消失嗎？"]);
  await page.getByRole("button", { name: "下一位入場" }).click();
  await expect(page.getByRole("button", { name: "不掃描、用預設影像" })).toBeVisible({ timeout: 8_000 });
});
