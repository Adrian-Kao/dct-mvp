import { expect, test, type Page } from "@playwright/test";
import { playStarGravity } from "./helpers";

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

test("磁星: holding 想念 pulls its neighbours in, pushes unrelated words away, and shows a surprising neighbour", async ({ page }) => {
  const shell = await openStation(page);
  await expect(page.getByRole("img", { name: /^磁星 想念/u })).toBeVisible();
  await expect(page.getByRole("button", { name: "拉遠", exact: true })).toBeDisabled();
  const field = (await page.locator(".gravity-field").boundingBox())!;
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
  await page.mouse.down();
  await expect(shell).toHaveAttribute("data-gravity-holding", "true");
  await expect(shell).toHaveAttribute("data-gravity-captured", /思念/u, { timeout: 6_000 });
  await expect(page.locator(".word-particle[data-word='股票']")).toHaveAttribute("data-pull", "pushed");
  await expect(page.locator(".magnet-found")).toContainText("相似度 0.91");
  await expect(page.locator(".magnet-note")).toContainText("前任", { timeout: 6_000 });
  await expect(page.locator(".system-line")).toHaveText(/它們靠得很近。原因：未知。/u);
  await expect(shell).toHaveAttribute("data-gravity-visited", "t04", { timeout: 4_000 });
  // The magnet follows the hand.
  await page.mouse.move(field.x + field.width * 0.3, field.y + field.height * 0.4, { steps: 5 });
  await page.mouse.up();
  await expect(shell).toHaveAttribute("data-gravity-holding", "false");
  await page.getByRole("button", { name: "旋鈕往前轉" }).click();
  await expect(page.locator(".knob-face")).toContainText("「人」");
  await expect(shell).toHaveAttribute("data-gravity-magnet", "t02");
});

test("注意力: pour 100% of the energy by mouse, pull some back, 注入, compare with the AI, every star, next token", async ({ page }) => {
  const shell = await openStation(page);
  // Three magnets by keyboard, then 拉遠 and into the attention part.
  await page.keyboard.press("Space");
  for (const visited of ["t04", "t04,t02", "t04,t02,t01"]) {
    await expect(shell).toHaveAttribute("data-gravity-visited", visited, { timeout: 6_000 });
    if (visited.length < 11) await page.keyboard.press("ArrowUp");
  }
  await page.getByRole("button", { name: "拉遠", exact: true }).click();
  await expect(page.locator(".galaxy")).toHaveCount(5);
  await expect(page.locator(".galaxy-map")).toContainText("思念星系");
  await page.getByRole("button", { name: "進入注意力" }).click();
  await expect(shell).toHaveAttribute("data-gravity-phase", "focus");
  await expect(page.getByRole("img", { name: /^目標星 人：？？的人/u })).toBeVisible();

  // 注入 needs some energy given out first.
  await page.keyboard.press("Enter");
  await expect(page.locator(".interaction-hint")).toContainText("先把能量分給其他星");

  const hold = async (name: RegExp, ms: number) => {
    const box = (await page.getByRole("img", { name }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
  };
  await hold(/^想念，分到/u, 2600); // more than 100% worth: capped at the whole pool
  await expect(shell).toHaveAttribute("data-gravity-reading", "被想念的人");
  await expect(shell).toHaveAttribute("data-gravity-energy", /t04:1\.00/u);
  await hold(/^一個，分到/u, 900); // the pool is empty, so 想念 gives way
  await expect(shell).toHaveAttribute("data-gravity-reading", "心裡那一個、被想念的人");
  const energy = (await shell.getAttribute("data-gravity-energy"))!;
  const total = energy.split(",").reduce((sum, entry) => sum + Number(entry.split(":")[1]), 0);
  expect(total).toBeCloseTo(1, 1);
  await hold(/^目標星 人/u, 400); // pulling back from the centre star
  await expect(page.locator(".energy-pool")).not.toContainText("已分出 100%");

  await page.getByRole("button", { name: "注入", exact: true }).click();
  await expect(shell).toHaveAttribute("data-gravity-phase", "injected");
  // Every star stays where it is: nothing merges.
  await expect(page.locator(".focus-star")).toHaveCount(7);
  await expect(page.locator(".focus-compare")).toContainText("AI 讀成：心裡那一個、被想念的人");
  await expect(page.locator(".focus-compare")).toContainText("attention sink");
  await expect(shell).toHaveAttribute("data-gravity-phase", "everyone", { timeout: 4_000 });
  await expect(page.locator(".head-legend")).toContainText("同時算，再疊加");
  await expect(page.locator(".gravity-beams path.is-head")).toHaveCount(21);
  await expect(shell).toHaveAttribute("data-gravity-phase", "predicted", { timeout: 4_000 });
  await expect(page.locator(".candidate-star")).toHaveCount(6);
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 4_000 });
  await expect(page.getByRole("img", { name: /候選字 想念，機率 41%（抽中）/u })).toBeVisible();
  await expect(page.locator(".focus-star")).toHaveCount(7);
  await expect(page.locator(".system-line")).toHaveText(/人看的是意思。模型看的是引力。/u);
  await expect(page.locator(".gravity-shell")).not.toContainText("理解");
  await expect(page.getByRole("button", { name: "帶著「想念」去站 3" })).toBeEnabled();
});

test("the keyboard path plays the whole station", async ({ page }) => {
  await openStation(page);
  await playStarGravity(page);
});

test("left alone for 15 seconds, the station demonstrates itself", async ({ page }) => {
  test.setTimeout(80_000);
  const shell = await openStation(page);
  await expect(shell).toHaveAttribute("data-gravity-holding", "true", { timeout: 18_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "galaxy", { timeout: 15_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "focus", { timeout: 10_000 });
  await expect(shell).toHaveAttribute("data-gravity-phase", "injected", { timeout: 22_000 });
  await expect(shell).toHaveAttribute("data-gravity-done", "true", { timeout: 6_000 });
});
