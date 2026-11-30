import { expect, test } from "@playwright/test";

test("a mouse slash only splits on a real tokenizer seam", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("減少動態").check();
  await page.getByLabel("場景").selectOption("tokenization");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const shell = page.locator(".tokenization-shell");

  // A stroke that misses the sentence is a whiff.
  await page.mouse.move(200, 560);
  await page.mouse.down();
  await page.mouse.move(400, 600, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: "劈空了" })).toBeVisible();
  await expect(shell).toHaveAttribute("data-slice-cuts", "0");

  const chars = page.locator(".slice-sentence span[aria-hidden='true']");
  /** Swipe through screen x, top to bottom (or bottom to top with `up`). */
  const swipeAt = async (x: number, up = false) => {
    const box = (await chars.first().boundingBox())!;
    const [from, to] = up ? [box.y + box.height + 80, box.y - 80] : [box.y - 80, box.y + box.height + 80];
    await page.mouse.move(x, from);
    await page.mouse.down();
    await page.mouse.move(x, to, { steps: 8 });
    await page.mouse.up();
  };

  // One arrow in the middle of the arena says which way to swing; the sentence itself carries no marks.
  const guide = page.locator(".slice-guide");
  await expect(guide).toHaveAttribute("data-dir", "down");
  await expect(guide).toContainText("這一輪：都往下揮");
  // Dashed lines mark every real seam: that's where to cut.
  await expect(page.locator(".seam-guide")).toHaveCount(6);

  // Between 想 and 念: same token, the blade bounces off.
  const xiang = (await chars.nth(5).boundingBox())!;
  const nian = (await chars.nth(6).boundingBox())!;
  await swipeAt((xiang.x + xiang.width + nian.x) / 2);
  await expect(page.getByRole("status")).toContainText("「想念」是同一塊 token");
  await expect(shell).toHaveAttribute("data-slice-cuts", "0");

  // Through the middle of 人: a character can't be split either.
  const ren = (await chars.nth(3).boundingBox())!;
  await swipeAt(ren.x + ren.width / 2);
  await expect(page.getByRole("status")).toContainText("「人」字中間");
  await expect(shell).toHaveAttribute("data-slice-cuts", "0");

  // On the seam between 念 and 一, but swung upward against the ↓ arrow: it bounces.
  const yi = (await chars.nth(7).boundingBox())!;
  const seam = (nian.x + nian.width + yi.x) / 2;
  await swipeAt(seam, true);
  await expect(page.getByRole("status")).toContainText("方向不對");
  await expect(shell).toHaveAttribute("data-slice-cuts", "0");

  // Same seam, swung down with the arrow: a real cut. The direction stays ↓ for the whole fall.
  await swipeAt(seam);
  await expect(page.getByRole("status")).toContainText("切中了");
  await expect(guide).toHaveAttribute("data-dir", "down");
  await expect(page.locator(".seam-guide")).toHaveCount(5);
  await expect(page.locator(".seam-guide").first()).toHaveAttribute("data-dir", "down");
  await expect(shell).toHaveAttribute("data-slice-cuts", "1");
});

test("the sentence lands from a different side each throw, can be cut on the way down, and any input can swing the blade", async ({ page }) => {
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("場景").selectOption("tokenization");
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await page.keyboard.press("d");
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const shell = page.locator(".tokenization-shell");
  await expect(page.locator(".slice-throw")).toHaveClass(/is-live/);
  const firstSide = await page.locator(".slice-throw").getAttribute("data-throw-from");
  await page.waitForTimeout(1_200); // mid-flight

  // A hand tracker (Kinect) swings the same blade with screen-pixel events: ↓ through 為什麼｜人.
  await page.evaluate(() => {
    const chars = document.querySelectorAll<HTMLElement>(".slice-char");
    const left = chars[2].getBoundingClientRect();
    const box = chars[3].getBoundingClientRect();
    const x = (left.right + box.left) / 2;
    const send = (phase: string, y: number) => window.dispatchEvent(new CustomEvent("before-the-answer:blade", { detail: { phase, x, y } }));
    send("start", box.top - 90);
    for (let step = 1; step <= 6; step += 1) send("move", box.top - 90 + step * ((box.height + 180) / 6));
    send("end", box.bottom + 90);
  });
  await expect(shell).toHaveAttribute("data-slice-cuts", "1");

  // Left alone, it hits the floor, shatters and is thrown again, keeping the cut.
  await expect(shell).toHaveAttribute("data-slice-misses", "1", { timeout: 10_000 });
  await expect(page.getByRole("status")).toContainText("從另一個方向再降落");
  await expect(page.locator(".slice-throw")).toHaveClass(/is-live/);
  await expect(page.locator(".slice-throw")).not.toHaveAttribute("data-throw-from", firstSide!);
  // Only now, with a new fall, does the direction change.
  await expect(page.locator(".slice-guide")).toHaveAttribute("data-dir", "down-right");
  await expect(shell).toHaveAttribute("data-slice-cuts", "1");
});
