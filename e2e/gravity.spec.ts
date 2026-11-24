import { expect, test } from "@playwright/test";

test("grabbing a star pulls weighted beams, the knob changes the law, and 塌縮 merges the strongest pulls", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption("vector");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const shell = page.locator(".gravity-shell");
  await expect(page.locator(".star")).toHaveCount(7);
  await expect(page.locator(".star.is-suggested")).toHaveCount(3);

  // Grab 想念 with the mouse: six beams, the thickest one to 人.
  await page.getByRole("button", { name: /^想念，編號/u }).click();
  await expect(shell).toHaveAttribute("data-gravity-grabbed", "t04");
  await expect(page.locator(".gravity-beams line")).toHaveCount(6);
  await expect(page.locator(".gravity-beams line.is-strongest")).toHaveCount(1);
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);
  await expect(page.locator(".gravity-console .interaction-hint")).toContainText("把「人」拉得最緊（43%）");

  // Turn the knob: the structure law pulls 想念 toward 會 instead.
  await page.getByRole("button", { name: "旋鈕往前轉" }).click();
  await expect(page.locator(".knob-face")).toContainText("法則：結構");
  await expect(page.locator(".gravity-console .interaction-hint")).toContainText("把「會」拉得最緊");

  // Let go and grab another star: the beams are redistributed.
  await page.getByRole("button", { name: /^想念，編號.*抓住了/u }).click();
  await expect(shell).toHaveAttribute("data-gravity-grabbed", "");
  await page.getByRole("button", { name: /^為什麼，編號/u }).click();
  await expect(shell).toHaveAttribute("data-gravity-grabbed", "t01");

  await page.getByRole("button", { name: "塌縮", exact: true }).click();
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-merged", "t01,t02,t03");
  await expect(page.locator(".new-star")).toContainText("為什麼 · 人 · 會");
  await expect(page.locator(".system-line")).toHaveText(/人看的是意思。模型看的是引力。/u);
  await expect(page.locator(".gravity-shell")).not.toContainText("理解");
  await expect(page.getByRole("button", { name: "新星射向站 3" })).toBeEnabled();
});
