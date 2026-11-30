import { expect, test } from "@playwright/test";

test("star snake: grab the lit star, eat strong pulls, bounce off weak ones, three rounds with the knob, then 塌縮", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption("vector");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const shell = page.locator(".gravity-shell");
  await expect(page.locator(".star")).toHaveCount(7);
  await expect(page.locator(".star.is-start")).toHaveCount(1);
  await expect(page.getByRole("img", { name: /^想念，編號.*發光/u })).toBeVisible();
  // Round 1 hints the strong pulls with faint beams; the knob and 塌縮 are dead mid-round.
  await expect(page.locator(".gravity-beams line.is-hint").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "旋鈕往前轉" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "塌縮", exact: true })).toBeDisabled();

  const center = async (name: RegExp) => {
    const box = (await page.getByRole("img", { name }).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 - 6 };
  };

  // Round 1 with the mouse: grab 想念, touch a weak star (為什麼) and bounce, then eat the second 人 (43%).
  const start = await center(/^想念，/u);
  const weak = await center(/^為什麼，/u);
  const strong = (await page.getByRole("img", { name: /^人，/u }).all())[1];
  const strongBox = (await strong.boundingBox())!;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expect(shell).toHaveAttribute("data-gravity-chain", "t04");
  await page.mouse.move(weak.x, weak.y);
  await expect(page.locator(".gravity-console .interaction-hint")).toContainText("引力太弱");
  await expect(shell).toHaveAttribute("data-gravity-chain", "t04");
  await page.mouse.move(strongBox.x + strongBox.width / 2, strongBox.y + strongBox.height / 2 - 6);
  await expect(shell).toHaveAttribute("data-gravity-chain", /^t04,t0[26]/u); // both 人 are strong pulls from 想念, and sit side by side
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);
  await page.mouse.up();
  await expect(shell).toHaveAttribute("data-gravity-phase", "await-knob", { timeout: 4_000 });
  await expect(page.locator(".gravity-prompt")).toHaveText("轉動旋鈕，換一組宇宙法則");
  await expect(page.locator(".round-stars li")).toHaveCount(1);

  // Turn the knob: law 2 (結構), round 2 starts on 為什麼. Keyboard: Space grabs, Space eats the strongest, Enter lets go.
  await page.getByRole("button", { name: "旋鈕往前轉" }).click();
  await expect(page.locator(".knob-face")).toContainText("法則：結構");
  await expect(shell).toHaveAttribute("data-gravity-round", "1");
  await page.keyboard.press("Space");
  await expect(shell).toHaveAttribute("data-gravity-chain", "t01");
  await page.keyboard.press("Space");
  await expect(shell).toHaveAttribute("data-gravity-chain", "t01,t02");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "await-knob", { timeout: 4_000 });

  // Round 3 under 情緒, then 塌縮 merges the three new stars.
  await page.keyboard.press("ArrowUp");
  await expect(shell).toHaveAttribute("data-gravity-round", "2");
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(shell).toHaveAttribute("data-gravity-phase", "await-collapse", { timeout: 4_000 });
  await expect(page.locator(".gravity-prompt")).toHaveText("按下塌縮");
  await page.getByRole("button", { name: "塌縮", exact: true }).click();
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
  await expect(shell).toHaveAttribute("data-gravity-merged", /^t04,t0[26]/u);
  await expect(page.locator(".new-star")).toContainText("能量");
  await expect(page.locator(".system-line")).toHaveText(/人看的是意思。模型看的是引力。/u);
  await expect(page.locator(".gravity-shell")).not.toContainText("理解");
  await expect(page.getByRole("button", { name: "新星射向站 3" })).toBeEnabled();
});

test("left alone for 15 seconds, the snake demonstrates itself", async ({ page }) => {
  test.setTimeout(40_000);
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption("vector");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  const shell = page.locator(".gravity-shell");
  await expect(shell).toHaveAttribute("data-gravity-chain", /^t04,t06/u, { timeout: 22_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "await-knob", { timeout: 8_000 });
});
