# Recurring events at Heritage Frederick

`npm run review:ical-series` compares a retained public calendar with the
existing dated-event parser and the checked-out curated and venue events. It
only prints a private review report. It cannot fetch a calendar, call a
database, dispatch a job, publish a show or renew an observation.

The pilot uses [ical.js](https://github.com/kewisch/ical.js) outside the
visitor and production ingestion paths. Heritage Frederick belongs to the existing
`warm-events` and `event-archive` calendar pipeline. Neither currently
retains the original calendar and authenticated response index this pilot
requires. The separate `native-venues` job does not own this feed and its
evidence is rejected. Only local synthetic calendars have been tested.
The number of additional public events remains unknown.

## Review a retained capture

Use the original private `index.json` and its adjacent response files in the
response format of `scripts/lib/native-source-review-evidence.ts`. The calendar
owner must identify itself as `warm-events` or `event-archive` and record its
actual source revision, invocation ID and attempt. A previously cached or
assembled event list cannot substitute for the original response. Authenticate
the owner, repository, source revision, run, attempt and index digest
independently against the original run record. The command checks local
consistency only. Never manufacture a capture, recrawl a missing source or
relabel a calendar as another publisher's evidence.

```sh
npm run --silent review:ical-series -- \
  --index="$PRIVATE_CAPTURE/index.json" \
  --index-sha256="$EXPECTED_INDEX_SHA256" \
  --source-revision="$CAPTURE_REVISION" \
  --select="heritage-frederick@$EXPECTED_BODY_SHA256" \
  --days=30
```

Use a private terminal. The command accepts only a complete, successful
calendar capture with a matching registry URL, final URL, observation,
record position, filename, original byte count and digest. Failed, redirected,
unselected and conflicting captures stay held. No source credentials are
required. Keep the report and both original files out of Git.

## Read the report

- `dated_entry` means the existing parser already saw the same title, start
  and venue in these bytes. `existing_event` matches a checked-out curated
  or venue row. Neither confirms archive delivery or public visibility.
- `series_overlap` marks a second occurrence with the same comparison key.
  Different showtimes remain separate. `review` means no such match was found.
- `original_start` identifies the original occurrence within its UID.
  `starts_at` reflects a supported change. Use `eastern_day` for date-only
  events. Midnight is an internal anchor when `all_day` is true.
  A `feed_default` venue still needs an independent location check.
- `held` records exclusions, cancellations, unsupported rules and other
  holds. Private meetings and closure notices do not become event suggestions.

Check each occurrence against the original event, including exceptions,
start and end, actual venue, school-show conditions, ticket status, and any
other existing source. The preview infers no end, ticket availability, price,
photo rights or current verification. The existing event owner and review
process remain responsible for all publication.

The review window defaults to 90 days and can be shortened. The tool
supports daily and weekly series, common monthly weekday patterns, extra
dates, excluded dates and individual changes. Eastern times follow the local
clock through daylight saving changes. UTC stays absolute. Missing or
ambiguous Eastern hours, unsupported zones, range overrides and complex
patterns are held. Limits include 1 MB of calendar bytes, 400 event
components, 256 extra and excluded dates per series, 2,048 iterator steps
per series, 10,000 across the capture and 500 comparison rows. Exceeding a
limit holds a series or stops the report. An incomplete report cannot prove
that no events were missed.
