/**
 * Local artwork for the small Today inset. Run with node --import tsx.
 * Streets, rail, parks and water only, from the bundled Protomaps / OpenStreetMap
 * county archive. Routes, labels and vehicle positions are separate UI layers.
 */
import { open, writeFile } from "node:fs/promises";
import { PMTiles } from "pmtiles";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import sharp from "sharp";
import { frame, previewPoint } from "../src/components/transit/TodayTransitGeometry.ts";

const path = "public/basemap/frederick-county.pmtiles";
const file = await open(path, "r");
const tiles = new PMTiles({
  getKey: () => path,
  getBytes: async (position, length) => {
    const data = new ArrayBuffer(length);
    if ((await file.read(new Uint8Array(data), 0, length, position)).bytesRead !== length) throw new Error("Short tile read");
    return { data };
  },
});
const z = 14;
const n = 2 ** z;
const tileX = lng => Math.floor((lng + 180) / 360 * n);
const tileY = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
const { width, height } = frame;
const layers = {
  park: 'fill="#1a332f"', water: 'fill="#204664"', minor: 'stroke="#303c49" stroke-width="1.3"',
  major: 'stroke="#414e5c" stroke-width="2.3"', highway: 'stroke="#475464" stroke-width="2.8"',
  rail: 'stroke="#586171" stroke-width="1.3" stroke-dasharray="4 6"', creek: 'stroke="#235777" stroke-width="2"',
};
const paths = Object.fromEntries(Object.keys(layers).map(k => [k, ""]));
try {
  for (let x = tileX(-77.471); x <= tileX(-77.373); x++) {
    for (let y = tileY(39.44); y <= tileY(39.388); y++) {
      const tile = await tiles.getZxy(z, x, y);
      if (!tile) throw new Error("Missing local basemap tile");
      const { layers: data } = new VectorTile(new PbfReader(new Uint8Array(tile.data)));
      for (const name of ["water", "landuse", "roads"]) {
        const layer = data[name];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i++) {
          const feature = layer.feature(i);
          const { kind, kind_detail: detail } = feature.properties;
          const key = name === "water" ? feature.type === 2 ? "creek" : kind !== "swimming_pool" && "water"
            : name === "landuse" ? ["park", "nature_reserve", "forest", "wood", "recreation_ground", "golf_course"].includes(kind) && "park"
              : { major_road: "major", minor_road: "minor", rail: "rail", highway: "highway" }[kind];
          if (!key || ["service", "parking_aisle", "driveway"].includes(detail)) continue;
          for (const line of feature.loadGeometry()) {
            paths[key] += line.map((pt, j) => {
              const lng = (x + pt.x / feature.extent) / n * 360 - 180;
              const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + pt.y / feature.extent) / n))) * 180 / Math.PI;
              const point = previewPoint(lat, lng);
              return (j ? "L" : "M") + point.x + "," + point.y;
            }).join("");
          }
        }
      }
    }
  }
} finally { await file.close(); }
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 1.5}" height="${height * 1.5}" viewBox="0 0 ${width} ${height}" fill="none" stroke-linejoin="round">
  <rect width="100%" height="100%" fill="#151d27"/>
  ${Object.entries(layers).map(([key, style]) => `<path ${style} d="${paths[key]}"/>`).join("")}
</svg>`;
await writeFile("public/images/frederick-streets.webp", await sharp(Buffer.from(svg)).webp({ quality: 87 }).toBuffer());
