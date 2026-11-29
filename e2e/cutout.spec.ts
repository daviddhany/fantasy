import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const PASS = "e2e-test-pass-1";
const ORIGIN = "http://localhost:3100";

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(PASS);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(/\/(dashboard|admin|choose)/);
  if (/\/choose/.test(page.url())) await page.getByTestId("league-0").click(); // the super admin picks a competition
  await page.waitForURL(/\/(dashboard|admin)/);
}

/** A person-like shape on a transparent background. */
const transparentPng = () =>
  sharp({ create: { width: 500, height: 700, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg width="500" height="700"><circle cx="250" cy="220" r="120" fill="#c68b5c"/><rect x="90" y="360" width="320" height="340" rx="120" fill="#e8415b"/></svg>'), top: 0, left: 0 }])
    .png()
    .toBuffer();

test.describe.configure({ mode: "serial" });

test("a background-removed cut-out is validated, stored with alpha and drawn over the card artwork", async ({ page }) => {
  await login(page, "mark");
  await page.goto("/profile");
  const cid = (await page.getByTestId("my-card").getAttribute("data-child-id"))!;
  expect(cid, "child id on the page").toBeTruthy();

  // an opaque image claiming to be a cut-out is refused (checked on the decoded pixels)
  const opaque = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#336" } }).png().toBuffer();
  const bad = await page.request.post("/api/photos", { headers: { origin: ORIGIN }, multipart: { childId: cid, cutout: "1", file: { name: "c.png", mimeType: "image/png", buffer: opaque } } });
  expect(bad.status()).toBe(422);
  const jpg = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#336" } }).jpeg().toBuffer();
  expect((await page.request.post("/api/photos", { headers: { origin: ORIGIN }, multipart: { childId: cid, cutout: "1", file: { name: "c.jpg", mimeType: "image/jpeg", buffer: jpg } } })).status()).toBe(422);

  const ok = await page.request.post("/api/photos", { headers: { origin: ORIGIN }, multipart: { childId: cid, cutout: "1", file: { name: "c.png", mimeType: "image/png", buffer: await transparentPng() } } });
  expect(ok.status()).toBe(200);
  await page.reload();
  const img = page.getByTestId("my-card").locator("img[data-cutout=true]");
  await expect(img).toBeVisible();
  const src = (await img.getAttribute("src"))!;
  const served = await page.request.get(src);
  const meta = await sharp(await served.body()).metadata();
  expect(meta).toMatchObject({ format: "webp", hasAlpha: true });
  expect(meta.width!).toBeLessThanOrEqual(600);
  expect(meta.height!).toBeLessThanOrEqual(720);
  // the supplied artwork is used unchanged for the default shared template
  await expect(page.getByTestId("my-card").getByTestId("player-card")).toHaveAttribute("data-art", "original");
  await page.getByTestId("my-card").screenshot({ path: "test-results/card-cutout.png", animations: "disabled" });
});

// Real background removal with a real portrait. Needs a sample photo: CUTOUT_SAMPLE=/path/to/portrait.jpg
test("remove background in the browser (real portrait)", async ({ page }) => {
  test.skip(!process.env.CUTOUT_SAMPLE, "set CUTOUT_SAMPLE to a portrait photo to run this check");
  test.setTimeout(180_000);
  await login(page, "youssef");
  await page.goto("/profile");
  await page.getByTestId("photo-input").setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: readFileSync(process.env.CUTOUT_SAMPLE!) });
  await page.getByTestId("remove-bg").click();
  await expect(page.getByTestId("crop-frame")).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: "test-results/cutout-crop.png" });
  await expect(page.getByTestId("photo-save")).toBeEnabled();
  await page.getByTestId("photo-save").click();
  const img = page.getByTestId("my-card").locator("img[data-cutout=true]");
  await expect(img).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("my-card").screenshot({ path: "test-results/card-real-cutout.png", animations: "disabled" });
});
