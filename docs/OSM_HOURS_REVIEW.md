# Review OpenStreetMap hours exceptions

Use this offline check to investigate a possible conflict before reviewing a listing. It writes a private JSON report to standard output. It never contacts Overpass, proposes a schedule for publication, changes observation clocks or drives “Open now”.

## Evidence and command

Follow [Reviewing scheduled OpenStreetMap hours](DATA_UPKEEP.md#reviewing-scheduled-openstreetmap-hours) first. Verify the scheduled workflow, run, attempt, source revision and downloaded artifact digest independently. Record the SHA-256 of the authenticated `index.json`. The digest of an untrusted file by itself cannot establish its origin. Use the pinned producer code or establish that its replay inputs and code are identical, and check the baseline against the intended reviewed checkout.

```sh
npm run --silent review:osm-exceptions -- \
  --evidence="$PRIVATE_ARTIFACT_DIR" \
  --run="$SOURCE_RUN" --attempt="$SOURCE_ATTEMPT" \
  --revision="$SOURCE_REVISION" --index-sha256="$INDEX_SHA256"
```

Keep the report outside the repository. It references the retained raw evidence and the local `src/data/places-osm-hours.json` baseline by digest. The check verifies the complete POST response, pinned place inputs and exact serialized collector output. A missing or changed binding stops the check. Preserve earlier mirror failures.

## Interpreting the report

The comparison covers seven days from the original capture. It uses Eastern time, the Maryland holiday rules in [opening_hours.js](https://github.com/opening-hours/opening_hours.js) and the captured coordinates for sunrise and sunset. A reference schedule may already have expired. Check its own dates and any later notices independently.

* `interval_conflict` flags different intervals in that window. Check the exact listing, all seven days and dated notices against a primary source. A calendar calculation alone cannot establish holiday service.
* `no_difference_in_window` can still hide exceptions outside that week. Both cases stay held.
* `check_identity` and `ambiguous_binding` require identity review. The diagnostic requires a unique existing OSM type and ID, matching names, consistent available address and phone details, and nearby in-area geometry. The primary name follows the collector’s first nonempty name, brand, short name, alternate name or official name. Where a street tag is present, the offline county address parser compares the street including its directional prefix or suffix. A strict mismatch can reflect harmless spelling differences.
* `older_capture`, `baseline_mismatch` and `unresolved_rule` stay unknown. School holidays, warnings, guessed intervals and unsupported syntax are held.
* Unbound conditional objects have no approved listing match. The report counts them separately and shows up to 20 object references. It checks rule syntax and intervals for at most the first 200 candidates, subject to the county geography check. `needs_binding` means the rule parsed but no business has been identified. These are regional object counts, not new listings.

The ordinary producer and its conservative weekly parser stay unchanged. Follow the existing independent acceptance process for any new evidence.
