import { test } from "@playwright/test";

// Screenshots for design review only (run with: npx playwright test e2e/shots.spec.ts)
test("design screenshots", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/login");
  await page.screenshot({ path: "shots/login.png" });
  await page.getByLabel("اسم المستخدم").fill("e2e_kid");
  await page.getByLabel("كلمة السر").fill("kid-password-123");
  await page.getByRole("button", { name: "ادخل" }).click();
  await page.waitForURL(/dashboard/);
  for (const p of ["dashboard", "team", "market", "standings", "profile"]) {
    await page.goto("/" + p);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `shots/${p}.png` });
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.goto("/dashboard");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.screenshot({ path: "shots/dashboard-dark2.png" });
});
