import { expect, test } from "@playwright/test";
import { playStarGravity, handOnQuestion } from "./helpers";

test("presenter jump to the star cluster still requires grabbing, collapsing, pumping and handing a question on", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) errors.push(message.text()); });
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("場景").selectOption("vector");
  await page.getByLabel("減少動態").check();
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });

  // 拉遠 stays off until three tokens have been held as a magnet.
  await expect(page.getByRole("button", { name: "拉遠", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "抽出下一個字之後才能前進" })).toBeDisabled();
  await playStarGravity(page);
  await page.getByRole("button", { name: "帶著「想念」去站 3" }).click();

  await expect(page.locator(".generation-shell")).toBeVisible({ timeout: 6_000 });
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });
  const pump = page.getByRole("button", { name: "壓一下" });
  for (let press = 0; press < 44; press += 1) await pump.click();
  await expect(pump).toBeDisabled({ timeout: 5_000 });
  await expect(page.locator(".chat-window")).toBeVisible({ timeout: 8_000 });
  await handOnQuestion(page, "為什麼會想家？");
  await page.getByRole("button", { name: "下一位入場" }).click();
  await expect(page.getByRole("button", { name: "不掃描、用預設影像" })).toBeVisible({ timeout: 8_000 });
  expect(errors).toEqual([]);
});
