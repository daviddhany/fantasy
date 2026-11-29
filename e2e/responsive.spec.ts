import { expect, test, type Page } from "@playwright/test";

// Every screen must fit a phone (no sideways page scroll) in both languages and both themes,
// and must not throw client-side errors. Runs against the seeded test data.
const PASS = "e2e-test-pass-1";

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(PASS);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(/\/(dashboard|admin|choose)/);
  if (/\/choose/.test(page.url())) await page.getByTestId("league-0").click(); // the super admin picks a competition
  await page.waitForURL(/\/(dashboard|admin)/);
}

const CHILD_PAGES = ["/dashboard", "/team", "/market", "/standings", "/profile", "/challenges", "/help"];
const ADMIN_PAGES = ["/admin", "/admin/season", "/admin/children", "/admin/activities", "/admin/participation", "/admin/rounds", "/admin/teams", "/admin/photos", "/admin/audit"];

async function setLocaleAndTheme(page: Page, locale: "ar" | "en", theme: "light" | "dark") {
  await page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3100" }]);
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
}

for (const [locale, theme] of [["ar", "dark"], ["en", "light"]] as const) {
  test(`all screens fit a phone (${locale}, ${theme})`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await setLocaleAndTheme(page, locale, theme);
    const check = async (url: string) => {
      await page.goto(url);
      await page.waitForLoadState("domcontentloaded");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `${url} overflows horizontally by ${over}px`).toBeLessThanOrEqual(1);
    };
    await login(page, "mina");
    for (const u of CHILD_PAGES) await check(u);
    await page.getByRole("button", { name: locale === "ar" ? "تسجيل الخروج" : "Log out" }).click();
    await page.waitForURL(/\/login/);
    await login(page, "admin");
    for (const u of ADMIN_PAGES) await check(u);
    if (theme === "light") await page.screenshot({ path: "test-results/admin-audit-light-en.png" });
    expect(errors).toEqual([]);
  });
}
