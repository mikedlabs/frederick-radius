# Data-confidence gate

## What a person can rely on

The [public limitations and correction link](https://frederickradius.app/trust#corrections)
tell testers how to report an error. Include the listing link, what you saw and
the date. Check the organizer or business before making a time-sensitive trip.

- For open or closed, require a verified ordinary schedule and a valid check no
  more than seven elapsed days old. Honor earlier expirations, notice holds,
  holiday exceptions and overnight intervals. Qualified schedules stay labeled
  for the particular service. Never include them in an open count.
- A special or happy hour needs its own dated check, source and confidence.
  A live offer also needs the venue to be confirmed open and the offer window
  to include the current time. Aging out does not mean the offer ended.
- Show scheduled events with their source and check age. A live label requires
  a trusted, timed performance with a published end. The check window narrows
  from seven days to 24 hours within 48 hours of the start. Treat an
  organizer's sold-out notice as specific to the performance.
- Use `SourceChip` and `FreshnessChip` for the individual fact. A listing
  edit cannot renew a schedule. Keep the forecast's original issue time and
  the source's own health distinct from page delivery.

## Check coverage without collecting

Run `./node_modules/.bin/tsx --tsconfig tsconfig.json scripts/hours-coverage.ts`
from the checkout. Feed Health and Data Steward also summarize current,
qualified, stale, unknown, held and soon-expiring schedules. Use the report
timestamp and revision when comparing runs.

Google refresh has three separate checkpoints. Verify the scheduled Vercel
run actually processed the intended cohort, match each resulting Supabase
observation to its identity and clock, then verify Data Steward proposed
those observations and the reviewed revision was published. A successful
policy hold, skipped job or old snapshot proves none of these. Preserve the
provider gates. First-party collection has its own review path in
[Data upkeep](DATA_UPKEEP.md). The legacy snapshot jobs concern
`data-snapshots` only.

## Review Overture Places

Prefer an existing retained capture. For an approved new extract, use DuckDB
with httpfs and a dated release from the
[Places guide](https://docs.overturemaps.org/guides/places/). The example pins
the December 16 edition. Use a new private directory outside the repository.

```sh
python3 scripts/overture/pull_and_reconcile.py --release 2026-12-16.0 --output "$packet"
npm run data:review -- --overture "$packet"
```

The extractor retains `request.json`, `receipt.json` and `places.geojson`
and runs the offline review unless given `--capture-only`. For a new screening
of an existing capture, preserve the old directory and copy the unchanged
original files to a new private directory. Run these commands there by
pointing `packet` at that directory from the repository root.

```sh
npm run discover:overture -- --packet "$packet"
npm run data:review -- --overture "$packet"
```

The first command creates `review.json` exclusively. The second compares a
replay against the saved queues, counts, receipt, catalog, overrides and
known identities. An unrelated stream may change the overall data version.
The legacy `--in` path produces unverified discovery leads only.

1. Pin the release, capture hash, feature index, source dataset and public
   slug. Compare the exact name, address, unit and location. Leave competing
   matches and redirects unresolved.
2. Confirm each missing contact independently with the business. Review the
   proposed field alongside the current `patch` in
   `src/data/places-overrides.json`. Merge only that approved field and
   retain the dated evidence. Keep any existing override and other fields.
3. Investigate operating status with the owner or an authoritative source.
   Record any confirmed change through normal listing review. A signal alone
   cannot close or reopen a listing. Check location suspects individually.
   Overture supplies no opening hours.
4. New-place leads require relevant categories and at least 0.90 confidence,
   with at most 15 per category shown. Previously known identities, including
   excluded listings, inform the screen. Each lead still needs normal review.
5. Use the existing selective rebuild and protected review process in
   [Data upkeep](DATA_UPKEEP.md) only after actual acceptance.

Credit Overture Maps Foundation. Keep raw features private. Before any
redistribution, check the [source terms](https://docs.overturemaps.org/attribution/)
and provide applicable license texts and notices for the selected sources,
including [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/) and
[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Review any database
combination with OpenStreetMap separately.

## Maryland park reference

The State of Maryland, MD iMAP and Department of Natural Resources supply
[protected land records](https://mdgeodata.md.gov/imap/rest/services/Environment/MD_ProtectedLands/FeatureServer/0).
The ledger defines the next manual comparison for IDs 156, 162, 441, 486 and
496 with ownership code `OWN`. The original broader extract also contained
right of way 155, which remains excluded. Preserve that original separately
from new comparisons. Recheck identities and ownership even when IDs match.
No periodic download runs. Use `npm run audit:sources` to check the ledger
entry and ownership. Use `npm run data:release:check` to verify the shipped
files against the release manifest, including the original metadata digest.
The [park validator](../src/lib/integrations/mdStateParkCapture.ts) checks
the reviewed feature identities, ownership and geometry digest for the place
pages and [publication report](../src/lib/quality/source-artifact-evidence.ts).
Run `npx vitest run src/lib/integrations/mdStateParks.spec.ts src/lib/quality/source-artifact-evidence.spec.ts`
to test those checks offline.

The existing Gambrill and Cunningham Falls details show selected state-owned
tracts in Frederick County. The outlines cannot establish entrances, access,
services, surveying or legal boundaries.

Retain the [original metadata](../public/data/md-imap/dnr-lands-metadata.xml)
unchanged and acknowledge the State with every display. Check its digest,
the exact property IDs, ownership, manager and the capture clock before
accepting a replacement. Suppress the outlines beyond 365 days.
City GIS redistribution, inspection records and additional market feeds
remain outside this release.
