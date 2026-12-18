/** Overture discovery stays offline and outside src/data. See docs/DATA_UPKEEP.md. */
import { discoverOnly, reviewPacket } from "./overture/packet";

const [option, path, ...extra] = process.argv.slice(2);
if (!path || extra.length || !["--packet", "--in"].includes(option)) {
  throw new Error("Expected --packet <private directory> or --in <unverified GeoJSON>.");
}
if (option === "--packet") reviewPacket(path);
else discoverOnly(path);
