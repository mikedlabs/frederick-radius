#!/usr/bin/env python3
"""One public Overture Places extract. The offline review never changes the catalog."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
# Match FREDERICK_GUIDE_BBOX. The subsequent review clips to the real boundary.
BBOX = [-77.700, 39.265, -77.130, 39.745]
CREDIT = "Data: Overture Maps Foundation"
LICENSES = ["https://cdla.dev/permissive-2-0/", "https://www.apache.org/licenses/LICENSE-2.0"]


def clock():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def capture(release, dest):
    import duckdb
    if not re.fullmatch(r"20\d{2}-\d{2}-\d{2}\.\d+", release):
        raise ValueError("Expected a dated Places release")
    if dt.date.fromisoformat(release[:10]) > dt.date.today():
        raise ValueError("Release is in the future")
    if dest.is_relative_to(ROOT):
        raise ValueError("Keep the private review packet outside this checkout")
    dest.mkdir(mode=0o700, exist_ok=False)
    src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"
    started = clock()
    with (dest / "request.json").open("x") as f:
        json.dump(dict(source=src, bbox=BBOX, started=started), f)
    con = duckdb.connect(config={"threads": 4, "memory_limit": "1GB"})
    con.execute("LOAD httpfs; SET s3_region='us-west-2'; SET http_retries=0;")
    result = con.execute("""
        SELECT id, version, names.primary, taxonomy.primary, basic_category,
               confidence, operating_status, to_json(addresses), to_json(sources),
               to_json(websites), to_json(phones),
               (bbox.xmin+bbox.xmax)/2, (bbox.ymin+bbox.ymax)/2
        FROM read_parquet(?, hive_partitioning=true)
        WHERE bbox.xmin BETWEEN ? AND ? AND bbox.ymin BETWEEN ? AND ?
              AND names.primary IS NOT NULL
        ORDER BY id, version
    """, [src, BBOX[0], BBOX[2], BBOX[1], BBOX[3]]).fetchall()
    observed = clock()
    if not result:
        raise ValueError("Empty upstream response, no queue created")
    def array(value):
        return json.loads(value) if value else []
    features = []
    for ident, version, name, category, basic, confidence, status, address, sources, web, phone, lng, lat in result:
        properties = dict(id=ident, version=version, names=dict(primary=name),
                          taxonomy=dict(primary=category), basic_category=basic,
                          categories=dict(primary=category or basic), confidence=confidence,
                          operating_status=status, addresses=array(address), sources=array(sources),
                          websites=array(web), phones=array(phone))
        features.append(dict(type="Feature", geometry=dict(type="Point", coordinates=[lng, lat]),
                             properties=properties))
    geo = dest / "places.geojson"
    with geo.open("x") as f:
        json.dump(dict(type="FeatureCollection", features=features), f, separators=(",", ":"), allow_nan=False)
    with (dest / "receipt.json").open("x") as f:
        json.dump(dict(format=1, release=release, source=src, bbox=BBOX, observed=observed,
                       credit=CREDIT, licenses=LICENSES, attribution="https://docs.overturemaps.org/attribution/",
                       sourceSchema="https://docs.overturemaps.org/schema/reference/places/place/",
                       rows=len(result), sha256=digest(geo), extractorSha256=digest(Path(__file__))),
                  f, indent=2)
    print(release, len(features), "private Places features", digest(geo), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", required=True, help="Dated release from the official Places guide")
    parser.add_argument("--output", type=Path, required=True, help="New private directory")
    parser.add_argument("--capture-only", action="store_true")
    args = parser.parse_args()
    directory = args.output.resolve()
    capture(args.release, directory)
    if not args.capture_only:
        subprocess.run(["npm", "run", "discover:overture", "--", "--packet", str(directory)], cwd=ROOT, check=True)
