import { expect, test, type Page } from "@playwright/test";
import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const PASS = "e2e-test-pass-1";
const KID = { user: "e2e_kid", pass: "kid-password-123" };
const CHILD = "ماريان"; // seeded child profile without an account
const photoFiles = (childId: string) => {
  const dir = path.join(process.cwd(), ".data-e2e", "photos", "00000000-0000-4000-8000-000000000001", childId);
  return existsSync(dir) ? readdirSync(dir) : [];
};

async function login(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم").fill(username);
  await page.getByLabel("كلمة السر").fill(password);
  await page.getByRole("button", { name: "ادخل" }).click();
  await page.waitForURL(/\/(dashboard|admin|choose)/);
  if (/\/choose/.test(page.url())) await page.getByTestId("league-0").click(); // the super admin picks a competition
  await page.waitForURL(/\/(dashboard|admin)/);
}
const logout = (page: Page) => page.getByRole("button", { name: "تسجيل الخروج" }).click().then(() => page.waitForURL(/\/login/));

async function testImage(w = 900, h = 1200) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 120, b: 200 } } })
    .composite([{ input: await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 240, g: 200, b: 60 } } }).png().toBuffer(), left: 300, top: 300 }])
    .jpeg()
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "30/1 2/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "31/1 14/1 0/1" } })
    .toBuffer();
}

test.describe.configure({ mode: "serial" });

test("onboarding: servant invites a child, guardian activates the account and creates a team", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await login(page, "admin", PASS);
  await page.goto("/admin/children");
  await page.getByTestId(`invite-${CHILD}`).click();
  const code = (await page.getByTestId("invite-code").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await page.keyboard.press("Escape");
  await logout(page);

  // wrong code is refused, weak password is refused
  await page.goto("/join");
  await page.getByLabel("كود الدعوة").fill("AAAA-BBBB-CCCC");
  await page.getByLabel("اسم المستخدم (إنجليزي)").fill(KID.user);
  await page.getByLabel("كلمة السر (8 حروف على الأقل)").fill(KID.pass);
  await page.getByLabel("أعد كتابة كلمة السر").fill(KID.pass);
  await page.getByRole("button", { name: "فعّل حسابي" }).click();
  await expect(page.locator("form p[role=alert]")).toContainText("كود الدعوة");

  await page.getByLabel("كود الدعوة").fill(code);
  await page.getByRole("button", { name: "فعّل حسابي" }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByText("يلا نعمل فريقك!")).toBeVisible();
  await page.getByLabel("اسم الفريق").fill("أبطال الاختبار");
  await page.getByText("نجمة").click();
  await page.getByRole("button", { name: "اعمل الفريق" }).click();
  await expect(page.getByText("أبطال الاختبار").first()).toBeVisible();

  // the code is single-use
  await logout(page);
  await page.goto("/join");
  await page.getByLabel("كود الدعوة").fill(code);
  await page.getByLabel("اسم المستخدم (إنجليزي)").fill("someone_else");
  await page.getByLabel("كلمة السر (8 حروف على الأقل)").fill(KID.pass);
  await page.getByLabel("أعد كتابة كلمة السر").fill(KID.pass);
  await page.getByRole("button", { name: "فعّل حسابي" }).click();
  await expect(page.locator("form p[role=alert]")).toContainText("كود الدعوة");
});

test("photo-based card: select, crop, preview in the card, upload, replace, delete; private access", async ({ page, browser, request }) => {
  page.on("dialog", (d) => d.accept());
  await login(page, KID.user, KID.pass);
  await page.goto("/profile");
  await expect(page.getByTestId("photo-status")).toContainText("أفاتار");
  await page.getByTestId("photo-input").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: await testImage() });
  await expect(page.getByTestId("bg-choice")).toBeVisible();
  await page.getByTestId("keep-photo").click();
  await expect(page.getByTestId("crop-frame")).toBeVisible();
  await page.getByLabel("تكبير").fill("1.5");
  const save = page.getByTestId("photo-save");
  await expect(save).toBeEnabled();
  // live preview renders inside the real card layout
  await expect(page.getByLabel("معاينة الكارت").locator("img")).toBeVisible();
  await save.click();
  await expect(page.getByText("اتحدّث كارتك")).toBeVisible();
  const img = page.getByTestId("my-card").locator("img");
  await expect(img).toBeVisible();
  const src = (await img.getAttribute("src"))!;
  expect(src).toMatch(/^\/api\/photos\/[0-9a-f-]{36}/);

  // served to the owner as a re-encoded WebP with no EXIF/GPS
  const res = await page.request.get(src);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/webp");
  const childIdFromSrc = src.split("/")[3].split("?")[0];
  expect(photoFiles(childIdFromSrc)).toHaveLength(1);
  const bytes = await res.body();
  const meta = await sharp(bytes).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 675, height: 600 });
  expect(meta.exif).toBeUndefined();

  // not available without a session
  const anon = await browser.newContext({ baseURL: "http://localhost:3100" });
  expect((await anon.request.get(src)).status()).toBe(401);
  await anon.close();

  // another family's account cannot upload for this child, and bogus files are rejected server-side
  const other = await browser.newContext({ baseURL: "http://localhost:3100" });
  const op = await other.newPage();
  await login(op, "mark", PASS);
  const childId = src.split("/")[3].split("?")[0];
  const evil = await op.request.post("/api/photos", { headers: { origin: "http://localhost:3100" }, multipart: { childId, file: { name: "x.jpg", mimeType: "image/jpeg", buffer: await testImage(400, 500) } } });
  expect(evil.status()).toBe(403);
  const own = await op.request.post("/api/photos", { headers: { origin: "http://localhost:3100" }, multipart: { childId: "00000000-0000-4000-8000-0000000000ff", file: { name: "x.jpg", mimeType: "image/jpeg", buffer: await testImage(400, 500) } } });
  expect(own.status()).toBe(403);
  await other.close();
  const fake = await page.request.post("/api/photos", { headers: { origin: "http://localhost:3100" }, multipart: { childId, file: { name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image at all, just text pretending") } } });
  expect(fake.status()).toBe(422);
  const csrf = await page.request.post("/api/photos", { headers: { origin: "http://evil.example" }, multipart: { childId, file: { name: "x.jpg", mimeType: "image/jpeg", buffer: await testImage(400, 500) } } });
  expect(csrf.status()).toBe(403);

  // replace: new object, old one gone
  await page.getByTestId("photo-input").setInputFiles({ name: "me2.jpg", mimeType: "image/jpeg", buffer: await testImage(700, 700) });
  await page.getByTestId("keep-photo").click();
  await expect(page.getByTestId("photo-save")).toBeEnabled();
  await page.getByTestId("photo-save").click();
  await expect(page.getByText("اتحدّث كارتك")).toBeVisible();
  await page.reload();
  const src2 = (await page.getByTestId("my-card").locator("img").getAttribute("src"))!;
  expect(src2).not.toBe(src);
  expect(photoFiles(childIdFromSrc)).toHaveLength(1); // the replaced object was deleted from storage

  // delete
  await page.getByRole("button", { name: "امسح صورتي" }).click();
  await expect(page.getByText("اتمسحت الصورة")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("my-card").locator("img")).toHaveCount(0);
  await expect(page.getByTestId("photo-status")).toContainText("أفاتار");
  expect(photoFiles(childIdFromSrc)).toHaveLength(0); // removed from storage too
});

test("every card shows the same shared rating and stats; only points (and the price they earn) differ", async ({ page }) => {
  await login(page, KID.user, KID.pass);
  await page.goto("/market");
  const cards = page.getByTestId("market-list").getByTestId("player-card");
  await expect(cards).toHaveCount(20);
  const texts = await cards.evaluateAll((els) =>
    els.map((e) => ({
      art: e.getAttribute("data-art"),
      // default template: rating and stats are printed on the supplied artwork (no live text); price is live
      rating: e.querySelector('[aria-label^="التقييم"]')?.getAttribute("aria-label") ?? "printed",
      stats: [...e.querySelectorAll('[dir="ltr"] .font-black')].map((n) => n.textContent).join(",") || "printed",
      price: e.querySelector('[aria-label^="السعر"]')?.getAttribute("aria-label"),
    })),
  );
  // price is points-based now (base 10 + earned bonus), so it is checked as a range, not for equality
  expect(new Set(texts.map((t) => JSON.stringify({ ...t, price: undefined }))).size).toBe(1);
  expect(texts[0]).toMatchObject({ art: "original", rating: "printed", stats: "printed" });
  for (const t of texts) expect(Number(t.price?.replace(/\D/g, ""))).toBeGreaterThanOrEqual(10);
});

test("squad creation from the market: buy 8, validation, first squad is free", async ({ page }) => {
  await login(page, KID.user, KID.pass);
  await page.goto("/market");
  await expect(page.getByTestId("budget-left")).toHaveText("100");
  const list = page.getByTestId("market-list").locator("li button");
  // prices follow earned points (>= 10 each), so the budget drops by at least 10 per purchase
  let left = 100;
  for (let i = 0; i < 8; i++) {
    await list.nth(i).click();
    await page.getByTestId("buy").click();
    await expect(async () => {
      const now = Number(await page.getByTestId("budget-left").innerText());
      expect(now).toBeLessThanOrEqual(left - 10);
      left = now;
    }).toPass();
  }
  // 9th purchase is impossible: squad is full
  await list.nth(9).click();
  await expect(page.getByTestId("buy")).toBeDisabled();
  await page.keyboard.press("Escape");
  // search + sort + filters
  await page.getByTestId("market-search").fill("مين");
  await expect(page.getByTestId("market-list").locator("li")).toHaveCount(1);
  await page.getByTestId("market-search").fill("");
  await page.getByRole("button", { name: "اللي في فريقي" }).click();
  await expect(page.getByTestId("market-list").locator("li")).toHaveCount(8);
  await page.getByRole("button", { name: "المتاحين" }).click();
  await expect(page.getByTestId("market-list").locator("li")).toHaveCount(12);

  await page.getByTestId("confirm-squad").click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("أول تشكيلة");
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByText("اتحفظ فريقك")).toBeVisible();
  await page.goto("/team");
  await expect(page.getByTestId("status")).toContainText("محفوظ");
  await expect(page.getByTestId("budget-left")).toHaveText(String(left));
  await expect(page.getByTestId("pitch").getByTestId("player-card")).toHaveCount(5);
  await expect(page.getByLabel("C", { exact: true }).or(page.getByLabel("القائد")).first()).toBeVisible();
});

test("transfers: one free, the next costs points; confirmation preview explains it", async ({ page }) => {
  await login(page, KID.user, KID.pass);
  await page.goto("/team");
  const bench = page.getByRole("region", { name: "الدكة" });

  const swapFirstSub = async () => {
    await bench.locator("button").first().click();
    await page.getByRole("button", { name: "بدّله بلاعب تاني" }).click();
    await page.getByRole("dialog").locator("ul li button").first().click();
    await expect(page.getByTestId("status")).toContainText("تغييرات");
    await expect(page.getByTestId("transfers-now")).not.toHaveText("0");
  };

  await swapFirstSub();
  await page.getByTestId("confirm-squad").click();
  const d1 = page.getByTestId("confirm-dialog");
  await expect(d1).toContainText("خارجين");
  await expect(d1).toContainText("داخلين");
  await expect(page.getByTestId("deduction")).toHaveText("0");
  await expect(d1).toContainText("بيستهلك رصيد التحويلات");
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByText("اتحفظ فريقك")).toBeVisible();
  await expect(page.getByTestId("status")).toContainText("محفوظ");

  await swapFirstSub();
  await page.getByTestId("confirm-squad").click();
  await expect(page.getByTestId("deduction")).toHaveText("-4"); // second transfer exceeds the free allowance
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("status")).toContainText("محفوظ");
  // the remaining budget depends on the swapped players' (points-based) prices; it must stay a valid amount
  expect(Number(await page.getByTestId("budget-left").innerText())).toBeGreaterThanOrEqual(0);

  // Triple Captain preview shows the consequences, then cancel it again
  await page.getByTestId("chip-TC").getByRole("button", { name: "فعّل الشيب" }).click();
  await expect(page.getByTestId("chip-dialog")).toContainText("الخصم دلوقتي");
  await page.getByTestId("chip-yes").click();
  await expect(page.getByTestId("chip-TC")).toContainText("شغال دلوقتي");
  await page.getByTestId("chip-TC").getByRole("button", { name: "شغال دلوقتي - إلغاء" }).click();
  await page.getByTestId("chip-yes").click();
  await expect(page.getByTestId("chip-TC").getByRole("button", { name: "فعّل الشيب" })).toBeVisible();
});

test("access control: children cannot reach admin, exports, other teams' pending squads", async ({ page }) => {
  await login(page, KID.user, KID.pass);
  await page.goto("/admin");
  await page.waitForURL(/\/dashboard/);
  expect((await page.request.get("/api/export/participation")).status()).toBe(403);
  expect((await page.request.get("/api/export/audit")).status()).toBe(403);
  // another manager's squad for the OPEN round is never visible
  await page.goto("/standings");
  const href = await page.getByTestId("standings").locator("a").first().getAttribute("href");
  const open = await page.request.get(`${href}?round=nonexistent`);
  expect(open.status()).toBe(404);
  // child-facing pages never mention private activity names
  for (const url of ["/dashboard", "/team", "/market", "/standings", "/profile"]) {
    await page.goto(url);
    const body = await page.locator("body").innerText();
    for (const w of ["القداس", "الألحان", "الاعتراف", "التسميع"]) expect(body).not.toContain(w);
  }
});

test("admin records participation in bulk; locked round scores; standings update", async ({ page, browser }) => {
  page.on("dialog", (d) => d.accept());

  // baseline standings as a child
  const kidCtx = await browser.newContext({ baseURL: "http://localhost:3100" });
  const kid = await kidCtx.newPage();
  await login(kid, "mina", PASS);
  await kid.goto("/standings");
  const readTotals = async () =>
    kid.getByTestId("standings").locator("li").evaluateAll((els) => els.map((e) => ({ name: e.querySelector(".text-lg")?.textContent ?? "", total: Number(e.querySelector('[data-testid="season-total"]')?.textContent) })));
  const before = await readTotals();
  expect(before.length).toBe(9); // 8 seeded teams + the new e2e team

  await login(page, "admin", PASS);
  // lock the open round (manual lock = audited, idempotent)
  await page.goto("/admin/rounds");
  await expect(page.getByTestId("round-status-4")).toHaveText("مفتوحة");
  await page.getByTestId("round-4").getByRole("button", { name: "اقفل دلوقتي (يدوي)" }).click();
  await expect(page.getByTestId("round-status-4")).toHaveText("مقفولة (مؤقتة)");

  // bulk participation for the liturgy occurrence of round 4
  await page.goto("/admin/participation");
  const occ = page.getByTestId("occ-select");
  const label = await occ.locator("option", { hasText: "الجولة 4 · حضور القداس الإلهي" }).first().textContent();
  await occ.selectOption({ label: label! });
  await page.getByRole("button", { name: "حدد الكل" }).click();
  await page.getByTestId("record-now").click();
  await expect(page.getByText("اتسجّل 20 مشاركة")).toBeVisible();
  await expect(page.getByTestId("records-table").locator("tbody tr")).toHaveCount(20);

  // quick points: search a name, pick it, add points (the round is locked, so they are added to it)
  const kidName = ((await page.getByTestId("players-grid").locator("li").first().innerText()).split("\n")[0] ?? "").trim();
  await page.locator("#qp-search").fill(kidName);
  await page.getByTestId("qp-match").first().click();
  await page.locator("#qp-points").fill("7");
  await page.getByTestId("qp-add").click();
  await expect(page.getByText("اتضاف 7 نقطة")).toBeVisible();

  // duplicates cannot be recorded twice
  await page.getByRole("button", { name: "حدد الكل" }).click();
  await expect(page.getByTestId("record-now")).toBeDisabled();

  // correction needs a reason and shows its impact first (advanced section, collapsed by default)
  await page.getByText("تصحيح سجل أو تعديل نقاط").click();
  await page.getByTestId("records-table").getByRole("button", { name: "تصحيح" }).first().click();
  await page.getByLabel("النقاط الصحيحة").fill("0");
  await expect(page.getByRole("button", { name: "طبّق التصحيح" })).toBeDisabled();
  await page.getByLabel("السبب (إجباري)").fill("اتسجل بالغلط");
  await page.getByRole("button", { name: "معاينة الأثر" }).click();
  await expect(page.getByRole("button", { name: "طبّق التصحيح" })).toBeEnabled();
  await page.getByTestId("apply-fix").click();
  await expect(page.getByTestId("records-table")).toContainText("نسخة القاعدة");

  // finalize round 4
  await page.goto("/admin/rounds");
  await page.getByTestId("round-4").getByRole("button", { name: "اعتمد النتايج" }).click();
  await expect(page.getByTestId("round-status-4")).toHaveText("معتمدة");

  // audit trail contains the corrective action with its reason
  await page.goto("/admin/audit");
  await expect(page.getByTestId("audit-table")).toContainText("participation.correct");
  await expect(page.getByTestId("audit-table")).toContainText("اتسجل بالغلط");

  // standings now reflect the new scores, sorted, with shared ranks only for equal totals
  await kid.reload();
  const after = await readTotals();
  expect(after.reduce((a, b) => a + b.total, 0)).toBeGreaterThan(before.reduce((a, b) => a + b.total, 0));
  const totals = after.map((r) => r.total);
  expect([...totals].sort((a, b) => b - a)).toEqual(totals);
  await expect(kid.locator('[data-mine="true"]')).toHaveCount(1);
  await kidCtx.close();

  // next round opened automatically; the e2e kid's squad was snapshotted and is now published read-only
  const k2 = await browser.newContext({ baseURL: "http://localhost:3100" });
  const p2 = await k2.newPage();
  await login(p2, KID.user, KID.pass);
  await p2.goto("/standings");
  await p2.getByTestId("standings").locator("li", { hasText: "أبطال الاختبار" }).locator("a").click();
  await expect(p2.getByTestId("history-view")).toContainText("إزاي اتحسبت النقاط");
  await k2.close();
});

test("language (Arabic/English, RTL/LTR) and light/dark theme are switchable and remembered", async ({ page }) => {
  await login(page, KID.user, KID.pass);
  await page.goto("/dashboard");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "فريقي" }).first()).toBeVisible();

  await page.getByTestId("lang-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("link", { name: "My team" }).first()).toBeVisible();
  await expect(page.getByText("Budget left")).toBeVisible();
  await page.goto("/team");
  await expect(page.getByTestId("status")).toContainText("Saved");
  await page.goto("/help");
  await expect(page.getByRole("heading", { name: "The rules, simply" })).toBeVisible();
  await page.reload(); // cookie keeps the choice
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // server-side messages are translated too
  await page.goto("/market");
  const res = await page.request.post("/api/photos", { headers: { origin: "http://localhost:3100" }, multipart: { childId: "x", file: { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") } } });
  expect((await res.json()).error).toBe("Not allowed");

  const before = await page.locator("html").getAttribute("data-theme");
  await page.getByTestId("theme-toggle").click();
  const after = await page.locator("html").getAttribute("data-theme");
  expect(after).not.toBe(before);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", after!);
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(bg).toMatch(after === "light" ? /255, 247, 224/ : /24, 8, 72/);

  await page.getByTestId("lang-toggle").click(); // back to Arabic for the following tests
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  if (after === "light") await page.getByTestId("theme-toggle").click();
});

// Controlled inputs: filling before React has hydrated is lost, so retry until the form reacts.
async function fillUntilEnabled(page: Page, form: ReturnType<Page["locator"]>, label: string, value: string) {
  const btn = form.getByRole("button", { name: "حفظ" });
  await expect(async () => {
    await form.getByLabel(label).fill(value);
    await expect(btn).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await btn.click();
}

test("a child edits their own name; a servant edits another child's name, avatar, photo and team", async ({ page, browser }) => {
  page.on("dialog", (d) => d.accept());
  await login(page, KID.user, KID.pass);
  await page.goto("/profile");
  const nameForm = page.locator("form", { has: page.getByLabel("اسم العرض") });
  await fillUntilEnabled(page, nameForm, "اسم العرض", "ماريان الكبيرة");
  await expect(page.getByText("اتحفظ الاسم")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("my-card")).toContainText("ماريان الكبيرة");
  const teamForm = page.locator("form", { has: page.getByLabel("اسم الفريق") });
  await fillUntilEnabled(page, teamForm, "اسم الفريق", "أبطال المستقبل");
  await expect(page.getByText("اتحفظ الفريق")).toBeVisible();

  // servant edits a different child (no account yet) - including a photo that needs no moderation
  const admin = await browser.newContext({ baseURL: "http://localhost:3100" });
  const ap = await admin.newPage();
  ap.on("dialog", (d) => d.accept());
  await login(ap, "admin", PASS);
  await ap.goto("/admin/children");
  await ap.getByTestId("child-link-إيريني").click();
  await fillUntilEnabled(ap, ap.locator("form", { has: ap.getByLabel("اسم العرض") }), "اسم العرض", "إيريني الصغيرة");
  // the page re-renders right after the save, so the heading is the reliable signal (the toast can already be gone)
  await expect(ap.locator("h2", { hasText: "إيريني الصغيرة" })).toBeVisible();
  await ap.getByLabel("أفاتار 5").click();
  const img = await testImage();
  await expect(async () => {
    await ap.getByTestId("photo-input").setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: img });
    await ap.getByTestId("keep-photo").click({ timeout: 1500 });
    await expect(ap.getByTestId("crop-frame")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 }); // the file input may be used before React hydrates
  await expect(ap.getByTestId("photo-save")).toBeEnabled();
  await ap.getByTestId("photo-save").click();
  await expect(ap.getByText("اتحدّث كارتك")).toBeVisible();
  await ap.reload();
  await expect(ap.locator("h2", { hasText: "إيريني الصغيرة" })).toBeVisible();
  await expect(ap.getByTestId("player-card").first().locator("img")).toBeVisible();
  await admin.close();
});

test("two competitions: the super admin chooses one, creates the second, and they stay separate", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم").fill("admin");
  await page.getByLabel("كلمة السر").fill(PASS);
  await page.getByRole("button", { name: "ادخل" }).click();
  await page.waitForURL(/\/choose/);
  await expect(page.getByTestId("league-0")).toBeVisible();

  await page.getByLabel("مسابقة جديدة (مثلاً: مسابقة سنة سادسة)").fill("مسابقة سنة سادسة");
  await page.getByRole("button", { name: "إنشاء المسابقة" }).click();
  await page.waitForURL(/\/admin/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("مسابقة سنة سادسة");
  await page.goto("/admin/children");
  await expect(page.locator("tbody tr")).toHaveCount(0); // the new competition starts without any child

  await page.goto("/choose");
  await expect(page.getByTestId("league-1")).toBeVisible();
  await page.getByTestId("league-0").click();
  await page.waitForURL(/\/admin/);
  await page.goto("/admin/children");
  expect(await page.locator("tbody tr").count()).toBeGreaterThan(5); // year 5 still has all its children
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("سادسة");
});
