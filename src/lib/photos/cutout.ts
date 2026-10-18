// Client-side background removal (runs on the child's own phone: the photo is not sent anywhere for this step).
// MediaPipe selfie segmentation (Apache-2.0). The WASM runtime and the ~250 KB model are served from this app
// (public/mediapipe), so no third-party CDN is contacted. Returns a transparent PNG of the person only.
import type { ImageSegmenter } from "@mediapipe/tasks-vision";

const MAX_SIDE = 1024;
let segmenterPromise: Promise<ImageSegmenter> | null = null;

function getSegmenter(): Promise<ImageSegmenter> {
  segmenterPromise ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") =>
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/mediapipe/selfie_segmenter.tflite", delegate },
        runningMode: "IMAGE",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU");
    }
  })();
  segmenterPromise.catch(() => (segmenterPromise = null)); // allow a retry after a failed load
  return segmenterPromise;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class CutoutError extends Error {}

export async function removeBackground(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const photo = document.createElement("canvas");
  photo.width = w;
  photo.height = h;
  const pctx = photo.getContext("2d", { willReadFrequently: true })!;
  pctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const result = (await getSegmenter()).segment(photo);
  const mask = result.confidenceMasks?.[0];
  if (!mask) throw new CutoutError("no mask");
  const values = mask.getAsFloat32Array();
  const mw = mask.width;
  const mh = mask.height;

  // Decide the polarity from the data: the person is usually around the centre, background at the borders.
  let centre = 0;
  let border = 0;
  let nc = 0;
  let nb = 0;
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      const v = values[y * mw + x];
      const inCentre = x > mw * 0.3 && x < mw * 0.7 && y > mh * 0.3 && y < mh * 0.8;
      const onBorder = x < mw * 0.08 || x > mw * 0.92 || y < mh * 0.05;
      if (inCentre) (centre += v), nc++;
      else if (onBorder) (border += v), nb++;
    }
  const invert = centre / nc < border / nb;

  const small = document.createElement("canvas");
  small.width = mw;
  small.height = mh;
  const sctx = small.getContext("2d")!;
  const sdata = sctx.createImageData(mw, mh);
  for (let i = 0; i < values.length; i++) {
    const a = invert ? 1 - values[i] : values[i];
    sdata.data[i * 4 + 3] = Math.round(a * 255);
  }
  sctx.putImageData(sdata, 0, 0);
  result.close();

  // Smooth upscale of the 256px mask to the photo size, then tighten the edge a little.
  const big = document.createElement("canvas");
  big.width = w;
  big.height = h;
  const bctx = big.getContext("2d", { willReadFrequently: true })!;
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  if ("filter" in bctx) bctx.filter = `blur(${Math.max(1, Math.round(w / 400))}px)`;
  bctx.drawImage(small, 0, 0, w, h);
  const alpha = bctx.getImageData(0, 0, w, h).data;
  const img = pctx.getImageData(0, 0, w, h);
  let kept = 0;
  for (let i = 0; i < w * h; i++) {
    const a = smoothstep(0.35, 0.7, alpha[i * 4 + 3] / 255);
    img.data[i * 4 + 3] = Math.round(a * 255);
    kept += a;
  }
  const share = kept / (w * h);
  if (share < 0.03 || share > 0.97) throw new CutoutError("no person found");
  pctx.putImageData(img, 0, 0);
  return new Promise((resolve, reject) => photo.toBlob((b) => (b ? resolve(b) : reject(new CutoutError("encode"))), "image/png"));
}
