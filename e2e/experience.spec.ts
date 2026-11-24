import { expect, test } from "@playwright/test";
import { grabAndCollapse, handOnQuestion } from "./helpers";

test("presenter jump to the star cluster still requires grabbing, collapsing, pumping and handing a question on", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/?renderer=2d");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.keyboard.press("d");
  await page.getByLabel("場景").selectOption("vector");
  await page.getByLabel("減少動態").check();
  await page.getByRole("button", { name: "跳至所選場景" }).click();
  await expect(page.locator("#stage-root")).toHaveAttribute("data-transition-phase", "idle", { timeout: 6_000 });

  // 塌縮 before any star was grabbed only shows a hint.
  await page.getByRole("button", { name: "塌縮", exact: true }).click();
  await expect(page.locator(".gravity-shell")).toHaveAttribute("data-gravity-merged", "");
  await expect(page.getByText("先伸手抓住一顆星，塌縮才會發生。")).toBeVisible();
  await expect(page.getByRole("button", { name: "塌縮之後才能前進" })).toBeDisabled();
  await grabAndCollapse(page);
  await page.getByRole("button", { name: "新星射向站 3" }).click();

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
