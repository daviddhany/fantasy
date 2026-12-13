import { expect, test, type Page } from "@playwright/test";
import { buildDemoState } from "../src/lib/testing/demo-data";

// Every login of the demo league opens every screen it can reach: no error page, no horizontal scrolling.
const PASS = "e2e-test-pass-1";
const CHILD_PAGES = ["/dashboard", "/team", "/market", "/standings", "/profile", "/challenges", "/help"];
const ADMIN_PAGES = ["/admin", "/admin/standings", "/admin/season", "/admin/children", "/admin/activities", "/admin/participation", "/admin/data", "/admin/rounds", "/admin/teams", "/admin/photos", "/admin/audit", "/admin/admins"];

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(PASS);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(/\/(dashboard|admin|choose)/);
  if (/\/choose/.test(page.url())) await page.getByTestId("league-0").click();
  await page.waitForURL(/\/(dashboard|admin)/);
}

async function visit(page: Page, paths: string[], who: string) {
  for (const p of paths) {
    const res = await page.goto(p);
    expect(res?.status(), `${who} ${p}`).toBeLessThan(400);
    await expect(page.locator("main")).toBeVisible();
    const body = await page.locator("body").innerText();
    expect(body, `${who} ${p}`).not.toMatch(/حصلت مشكلة غير متوقعة|Application error|Unhandled Runtime Error/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${who} ${p} scrolls sideways`).toBeLessThanOrEqual(1);
  }
}

test("every account in the league opens all its screens", async ({ browser }) => {
  test.setTimeout(900_000);
  const demo = buildDemoState(new Date(), PASS);
  const kids = demo.accounts.filter((a) => a.role === "guardian").map((a) => a.username);
  expect(kids.length).toBeGreaterThanOrEqual(8);
  for (const u of kids) {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3100", locale: "ar-EG", viewport: { width: 412, height: 915 } });
    const page = await ctx.newPage();
    await login(page, u);
    await visit(page, CHILD_PAGES, u);
    // a child never reaches the admin area or the servants' table
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin/);
    await ctx.close();
  }
  const ctx = await browser.newContext({ baseURL: "http://localhost:3100", locale: "ar-EG", viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  await login(page, "admin");
  await visit(page, ADMIN_PAGES, "admin");
  await ctx.close();
});
