import sharp from "sharp";

export const ALLOWED_FORMATS = ["jpeg", "png", "webp"] as const;
export const MAX_DECODED_DIMENSION = 6000;
export const MAX_DECODED_PIXELS = 24_000_000;
// Matches the photo window of the player card (≈ 9:8 landscape-ish) so what users crop is what the card shows.
export const OUT_WIDTH = 675;
export const OUT_HEIGHT = 600;
// Background-removed player cut-out (transparent WebP, portrait).
export const CUT_WIDTH = 600;
export const CUT_HEIGHT = 720;

export class PhotoError extends Error {
  constructor(
    public code: "too_large" | "bad_type" | "bad_image" | "too_many_pixels" | "too_small",
    public messageAr: string,
  ) {
    super(code);
  }
}

/**
 * Validates the REAL file contents (not the extension / client MIME), enforces size and decoded
 * dimension limits, auto-rotates, crops to the card ratio, and re-encodes to WebP. Re-encoding drops
 * all metadata (EXIF, GPS, ICC, comments): sharp keeps none unless asked to.
 */
export async function processPhoto(input: Buffer, opts: { maxBytes: number; cutout?: boolean }): Promise<{ data: Buffer; width: number; height: number }> {
  if (input.length === 0) throw new PhotoError("bad_image", "الصورة فاضية.");
  if (input.length > opts.maxBytes)
    throw new PhotoError("too_large", `الصورة كبيرة، الحد الأقصى ${Math.round(opts.maxBytes / 1024 / 1024)} ميجا.`);
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_DECODED_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw new PhotoError("bad_image", "مش قادرين نقرا الصورة دي. جرّب صورة تانية.");
  }
  if (!meta.format || !(ALLOWED_FORMATS as readonly string[]).includes(meta.format))
    throw new PhotoError("bad_type", "نوع الصورة لازم يكون JPEG أو PNG أو WebP.");
  const { width = 0, height = 0 } = meta;
  if (width < 100 || height < 100) throw new PhotoError("too_small", "الصورة صغيرة أوي، اختار صورة أوضح.");
  if (width > MAX_DECODED_DIMENSION || height > MAX_DECODED_DIMENSION || width * height > MAX_DECODED_PIXELS)
    throw new PhotoError("too_many_pixels", "أبعاد الصورة كبيرة أوي.");
  if (opts.cutout) {
    // A cut-out must really have a transparent background (checked on the decoded pixels, not on the claim).
    if (!meta.hasAlpha) throw new PhotoError("bad_image", "الصورة بدون الخلفية لازم تكون شفافة.");
    try {
      const alpha = await sharp(input, { limitInputPixels: MAX_DECODED_PIXELS }).ensureAlpha().extractChannel(3).stats();
      const mean = alpha.channels[0].mean;
      if (mean > 250 || mean < 5) throw new Error("alpha");
      const data = await sharp(input, { limitInputPixels: MAX_DECODED_PIXELS, failOn: "error" })
        .rotate()
        .resize(CUT_WIDTH, CUT_HEIGHT, { fit: "inside" })
        .webp({ quality: 85, alphaQuality: 90 })
        .toBuffer();
      const out = await sharp(data).metadata();
      return { data, width: out.width ?? CUT_WIDTH, height: out.height ?? CUT_HEIGHT };
    } catch {
      throw new PhotoError("bad_image", "الصورة بدون الخلفية مش مظبوطة، جرّب تاني.");
    }
  }
  try {
    const data = await sharp(input, { limitInputPixels: MAX_DECODED_PIXELS, failOn: "error" })
      .rotate()
      .resize(OUT_WIDTH, OUT_HEIGHT, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .toBuffer();
    return { data, width: OUT_WIDTH, height: OUT_HEIGHT };
  } catch {
    throw new PhotoError("bad_image", "مش قادرين نعالج الصورة دي. جرّب صورة تانية.");
  }
}
