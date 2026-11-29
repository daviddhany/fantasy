import { test } from "@playwright/test";

// Screenshots for design review only (run with: npx playwright test e2e/shots.spec.ts)
test("admin screenshots", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم").fill(process.env.SHOT_USER ?? "admin");
  await page.getByLabel("كلمة السر").fill(process.env.SHOT_PASS ?? "e2e-test-pass-1");
  await page.getByRole("button", { name: "ادخل" }).click();
  await page.waitForURL(/\/(admin|choose)/);
  if (/\/choose/.test(page.url())) await page.screenshot({ path: "shots/choose.png" });
  if (/\/choose/.test(page.url())) await page.getByTestId("league-0").click();
  await page.waitForURL(/\/admin/);
  await page.goto("/admin/children");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "shots/admin-closed.png" });
  await page.getByRole("button", { name: "القائمة" }).evaluate((b: HTMLElement) => b.click());
  await page.waitForTimeout(400);
  await page.screenshot({ path: "shots/admin-open.png" });
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.reload();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "shots/admin-desktop.png" });
});
