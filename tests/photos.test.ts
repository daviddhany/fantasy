import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PhotoError, processPhoto } from "@/lib/photos/process";
import { newPhotoPath } from "@/lib/photos/storage";

const MB = 1024 * 1024;
const jpegWithGps = () =>
  sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .withExif({ IFD0: { Copyright: "secret-owner" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "30/1 2/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "31/1 14/1 0/1" } })
    .toBuffer();

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof PhotoError) return e.code;
    throw e;
  }
  return null;
};

describe("photo processing", () => {
  it("re-encodes to a 675x600 WebP and strips all metadata including GPS", async () => {
    const input = await jpegWithGps();
    expect((await sharp(input).metadata()).exif).toBeDefined(); // the upload really carried EXIF
    const out = await processPhoto(input, { maxBytes: 5 * MB });
    const meta = await sharp(out.data).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 675, height: 600 });
    expect(meta.exif).toBeUndefined();
    expect(out.data.includes(Buffer.from("secret-owner"))).toBe(false);
    expect(out.data.includes(Buffer.from("GPS"))).toBe(false);
  });

  it("accepts JPEG, PNG and WebP by their real content", async () => {
    const base = sharp({ create: { width: 300, height: 400, channels: 3, background: "#336" } });
    for (const buf of [await base.clone().jpeg().toBuffer(), await base.clone().png().toBuffer(), await base.clone().webp().toBuffer()])
      expect((await processPhoto(buf, { maxBytes: 5 * MB })).width).toBe(675);
  });

  it("rejects non-images and unsupported types regardless of the claimed extension", async () => {
    expect(await code(processPhoto(Buffer.from("<script>alert(1)</script>"), { maxBytes: MB }))).toBe("bad_image");
    expect(await code(processPhoto(Buffer.from("GIF89a" + "x".repeat(200)), { maxBytes: MB }))).toBe("bad_image");
    const gif = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#fff" } }).gif().toBuffer();
    expect(await code(processPhoto(gif, { maxBytes: MB }))).toBe("bad_type");
    const tiff = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#fff" } }).tiff().toBuffer();
    expect(await code(processPhoto(tiff, { maxBytes: MB }))).toBe("bad_type");
    expect(await code(processPhoto(Buffer.alloc(0), { maxBytes: MB }))).toBe("bad_image");
  });

  it("enforces the configurable byte limit and the decoded-dimension limit", async () => {
    const big = await sharp({ create: { width: 1200, height: 1600, channels: 3, background: "#000", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).png().toBuffer();
    expect(big.length).toBeGreaterThan(1 * MB);
    expect(await code(processPhoto(big, { maxBytes: 1 * MB }))).toBe("too_large");
    const wide = await sharp({ create: { width: 6500, height: 120, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(wide.length).toBeLessThan(MB);
    expect(await code(processPhoto(wide, { maxBytes: 5 * MB }))).toBe("too_many_pixels");
    const tiny = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(await code(processPhoto(tiny, { maxBytes: MB }))).toBe("too_small");
  });

  it("honours EXIF orientation before cropping", async () => {
    const landscape = await sharp({ create: { width: 800, height: 400, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 0, g: 0, b: 255 } } }).png().toBuffer(), left: 0, top: 0 }])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const out = await processPhoto(landscape, { maxBytes: 5 * MB });
    const raw = await sharp(out.data).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => raw.data.subarray((y * raw.info.width + x) * raw.info.channels, (y * raw.info.width + x) * raw.info.channels + 3);
    // orientation 6 rotates 90deg clockwise: the blue square (left) ends up at the top
    expect(px(300, 100)[2]).toBeGreaterThan(200);
    expect(px(300, 500)[0]).toBeGreaterThan(200);
  });
});

describe("background-removed cut-outs", () => {
  const person = () =>
    sharp({ create: { width: 500, height: 700, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg width="500" height="700"><circle cx="250" cy="220" r="120" fill="#c68b5c"/><rect x="90" y="360" width="320" height="340" rx="120" fill="#e8415b"/></svg>'), top: 0, left: 0 }])
      .png()
      .toBuffer();

  it("keeps the transparent background and fits the card's cut-out box", async () => {
    const out = await processPhoto(await person(), { maxBytes: 5 * MB, cutout: true });
    const meta = await sharp(out.data).metadata();
    expect(meta).toMatchObject({ format: "webp", hasAlpha: true });
    expect(meta.width!).toBeLessThanOrEqual(600);
    expect(meta.height!).toBeLessThanOrEqual(720);
    expect(meta.exif).toBeUndefined();
  });

  it("refuses an image that only claims to be a cut-out (no real transparency)", async () => {
    const opaque = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#336" } }).png().toBuffer();
    expect(await code(processPhoto(opaque, { maxBytes: MB, cutout: true }))).toBe("bad_image");
    const jpg = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#336" } }).jpeg().toBuffer();
    expect(await code(processPhoto(jpg, { maxBytes: MB, cutout: true }))).toBe("bad_image");
    const clear = await sharp({ create: { width: 400, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    expect(await code(processPhoto(clear, { maxBytes: MB, cutout: true }))).toBe("bad_image"); // fully transparent = nothing there
  });
});

describe("storage paths", () => {
  it("are server-generated, namespaced by league/child, and reject traversal", () => {
    expect(newPhotoPath("league-1", "child_abc123")).toMatch(/^league-1\/child_abc123\/[0-9a-f-]{36}\.webp$/);
    expect(newPhotoPath("league-1", "child_abc123", true)).toMatch(/.cutout.webp$/);
    expect(() => newPhotoPath("league-1", "../../etc")).toThrow();
    expect(() => newPhotoPath("a/b", "child_x")).toThrow();
  });
});
