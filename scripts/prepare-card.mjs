// Builds the card artwork from design/card-original.png:
//   public/card/frame.webp         - the supplied card, UNCHANGED (only re-encoded to WebP)
//   public/card/frame-custom.webp  - same card with the baked-in stat numbers painted out. Used only when an admin
//                                    changes the shared rating/stats (then live text is drawn instead) and on the
//                                    small pitch cards.
import sharp from "sharp";
const src = "design/card-original.png";
await sharp(src).webp({ quality: 95, alphaQuality: 100, effort: 6 }).toFile("public/card/frame.webp");
const strip = await sharp(src).extract({ left: 30, top: 578, width: 540, height: 30 }).resize(540, 100, { fit: "fill" }).blur(1.2).toBuffer();
await sharp(src).composite([{ input: strip, left: 30, top: 622 }]).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toFile("public/card/frame-custom.webp");
console.log("card assets written");
