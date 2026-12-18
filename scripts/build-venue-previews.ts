/** Offline only. Derive tiny placeholders from local, approved photo bytes.
 * Hash decoding and image conversion stay out of the browser. */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { rgbaToThumbHash, thumbHashToRGBA } from "thumbhash";
import { OWNED_PLACE_PHOTOS } from "@/lib/owned-place-photos";
import { LANDMARK_PHOTOS } from "@/lib/integrations/wikimedia";

async function main() {
  const paths = new Set([
    ...Object.values(OWNED_PLACE_PHOTOS).map(p => p.src),
    ...Object.values(LANDMARK_PHOTOS).flatMap(p => p.verified && p.licenseUrl && p.localSrc ? [p.localSrc] : []),
  ]);
  const previews: Record<string, string> = {};
  const direct: Record<string, string> = {};
  for (const src of [...paths].sort()) {
    if (!/^\/(?:images|place-photos|history-photos)\/[\w .\/-]+\.(?:jpe?g|png|webp)$/i.test(src) || src.includes("..")) throw new Error(src);
    const bytes = await readFile(join("public", src));
    const { data, info } = await sharp(bytes).rotate().resize(80, 80, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { rgba, w, h } = thumbHashToRGBA(rgbaToThumbHash(info.width, info.height, data));
    const thumb = sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } });
    const compress = async (input: ReturnType<typeof sharp>) => (await input.resize(10, 10, { fit: "inside" }).webp({ quality: 38 }).toBuffer()).toString("base64");
    [previews[src], direct[src]] = await Promise.all([compress(thumb), compress(sharp(bytes).rotate())]);
  }
  const size = (m: Record<string, string>) => gzipSync(JSON.stringify(m)).byteLength;
  const output = JSON.stringify(previews, null, 2) + "\n";
  const file = "src/lib/venue-previews.json";
  if (process.argv.includes("--check")) {
    if (await readFile(file, "utf8") !== output) throw new Error("Run npm run build:venue-previews and review the changes.");
  } else {
    await writeFile(file, output);
  }
  console.log({ files: paths.size, thumbhashGzip: size(previews), directGzip: size(direct) });
}

main().catch(error => { console.error(error); process.exitCode = 1; });
