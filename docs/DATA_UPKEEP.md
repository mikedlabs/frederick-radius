# Daily listing and event upkeep

Daily collection must produce useful published facts, preserve the date each
source was actually observed, and stay within a finite spending boundary.
A successful fetch, a reviewed main artifact and a verified public deployment
are separate outcomes.

## Data confidence and public reference layers

Use the [review and release guide](DATA_CONFIDENCE.md) for schedule and event
checks, private Overture review, and Maryland park references. The manual
legacy refresh and freshness workflows support `data-snapshots` only.
Their success cannot establish production freshness.

## Weekend discovery review

Two read-only tools inspect authenticated originals outside the app. [Recurring events](ICAL_SERIES_REVIEW.md) compares Heritage Frederick dates against the existing import. [Conditional hours](OSM_HOURS_REVIEW.md) flags exceptions in scheduled OpenStreetMap evidence. Run them only on retained, authenticated input. Neither changes the collection schedule, consumes a publisher application, verifies a public listing, extends its expiry or grants a new source read.

## Owners and cadence

GitHub schedules use UTC. They run without this Mac being open. Start times can
be delayed by GitHub; these are windows, not guaranteed publication deadlines.

| Owner | Window | Scope and publication rule |
| --- | --- | --- |
| `transit-steward.yml` | Daily 07:23 | Public Frederick GTFS. Existing review and release checks remain. |
| `data-steward.yml` official-hours jobs | Daily 09:17 | Both required library pages plus the exact reviewed native merchant URLs in the current registry. Qualified venue, dinner and taproom schedules remain display-only. Unchanged accepted facts may renew observations after checks; changed facts and removed holds need review. The two manual sources are preserved without a request or new date. Run summaries derive their source/binding counts from the current registry. |
| Existing Codex data upkeep, manual merchant cohort | Review before evidence expires | Sumittra and Curious Iguana only. Read their official pages through the existing Firecrawl connection when evidence is within 48 hours of expiry. A private preflight reserves each attempt before a read, capped at two attempts per UTC day and 30 per UTC month. No automatic paid GitHub job. |
| `ingest-venues.yml` native job | Daily 11:07 | Banyan, Weinberg and New Spire native sources. No model, Firecrawl key, browser or paid-review prerequisite. Future changes need review. Failed/unselected sources retain their rows and dates. |
| `refresh-commerce-links.yml` native mode | Daily 12:37 | At most 20 eligible official business sites and one same-host follow page each. The same static responses supply private listing-intake evidence as well as commerce links. Finite body/deadline, no retries, redirects or destination probes. New/changed facts need review. |
| `listing-maintenance.yml` | Daily 14:07 | Offline reconciliation of every promoted public listing, per-field states, town/category totals and bounded source candidates. No merchant or provider requests. |
| `build-marc-schedule.yml` | Monthly, day 1 at 08:00 | Existing public MARC GTFS cadence, hosted runtime capped at 15 minutes, isolated review publisher. No dependency on an unregistered NAS. |

Staggering leaves room for protected checks between publishers. It reduces
collisions but does not waive the current-main guard. An app merge or a long
verification can still require reconciliation.

## Protected publication evidence

Native `pull_request` runs supply the required `verify` and `style-lint`
checks. The existing `automated-pr-checks.yml` caller loads a bounded helper
from the exact current protected-main revision. It revalidates the same-repository
open PR, exact current main/base/head/content-proven merge and complete unchanged
branch-specific path allowlist before approving only the exact existing eligible
held CI/style runs. Already running or completed native runs are observed, never
rerun. GitHub's workflow list may omit a PR association that is present in the
individual run. An empty list association permits a detail-backed fallback only
while auto-merge is explicitly disabled. The selected run's detail must still
identify the exact PR, head, attempt and check suite; missing or mismatched
fields remain held. The guard rechecks the unqueued state through approval.
During initial discovery only, an explicitly empty detail association may be
read at most four times for the same run IDs, attempts and check suites, with
four-second gaps (at most twelve seconds per workflow). Main, head and the
content-proven merge are revalidated around each wait and before approval.
Already-queued runs with empty list associations remain held, so this is not a
complete repair of automatic publishing. API reads and approval cannot be made
atomic; source facts still require separate review. The private receipt records
each association state, count and read. Old, moved, forked, ambiguous, missing or otherwise
ineligible runs stay held. A failed approval, including HTTP 403, requires an owner to inspect and
approve the recorded exact native run IDs in GitHub; it does not fall back to a
manual dispatch, copied check, new token, service, ruleset change or relaxed gate.

CI classifies native PRs through the same protected-main helper before checkout
or dependency installation. Only a positively verified data-only result may use
the focused artifact gate. Ordinary code PRs and manual dispatches retain the full application gate.
Recognized same-repository publisher bot PRs with stale, moved, missing or
uncertain identity/bootstrap/API evidence fail preflight and remain held; a
full application pass cannot replace current-main data publication authority. Both classification and
execution approval retain exact private receipts even when their preflight fails.
The data-only job repeats the same current-main/PR proof after its artifact
gates; main/head/base movement during execution remains held. No publisher
source credentials are exposed to PR code.

Execution approval starts tests; it does not accept source facts, remove review
holds, renew timestamps or add auto-merge authority. The caller's existing review
and auto-merge policy remains separate. Passing native tests is still not
publication: require the protected merge and its rule evaluation, then the exact
ready Vercel deployment and relevant public checks before saying an update is live.

### Preserve the native source originals

Native venue and Frederick transit jobs retain a separate authenticated
`native-venue-source-evidence-<run>-<attempt>` or
`transit-source-evidence-<run>-<attempt>` artifact for seven days. These wrap the
existing responses; they add no requests, retries, models or providers. Raw
bytes never enter Git, generated client datasets or publication allowlists.

The monthly MARC owner separately retains `marc-source-evidence-<run>-<attempt>`
for seven days, including same-transfer headers and failed originals. Its official
MTA endpoint redirects to the exact reviewed MDOT S3 ZIP destination declared in
the builder. curl follows at most one HTTPS redirect without retry; capture
accepts only the reviewed request/destination pair after that transfer and
rejects off-pair destinations. The original observation and ZIP hash survive offline
replay; optional-file read failures cannot silently remove holiday exceptions.
MARC's 8 MB archive limit and existing 45-day freshness gate remain separate
from Frederick transit. Each collector validates the file it just built with
`npm run validate:transit-data -- --frederick` or `-- --marc`, and that run
fails when the schedule is old or has ended. The plain command runs on every
pull request, where it prints the same age as a warning, because a passing date
is not a defect in an unrelated change. In production, the source ledger marks
the bus schedule stale after 10 days and the nightly curated freshness report
names it after 14. That report also names the MARC timetable after 45 days, or
two weeks before its last weekly day. After that day the app says MARC times are
unavailable. It never says that no trains run.

The same report names each listing reviewed as open 24 hours two weeks before
its review ends. The app hides those hours after the date, so renew the
review in `src/lib/hours-visitability.ts` once its source has been checked.

Each index pins the source revision, native run/attempt, exact source identity,
request method and URL, actual response observation, original byte count and
SHA-256. Venue pagination records its filter and offset without copying the
request nonce into the index. The original landing page and pagination JSON
remain available for authoritative offline replay. Transit retains every read
response from its existing three-attempt ZIP policy, including unsuccessful
archive candidates. A retention failure cannot initiate another source retry.

`collection_complete` means every selected source has an outcome, not that every
source succeeded or any changed fact was accepted. Failed and unselected source
outcomes remain separate; unselected sources get no new observation. Missing,
over-limit or timed-out bodies have no invented hash or zero-byte original.
Completed indexes also bind the exact generated source output hashes. Missing
originals from older runs remain unknown; these hooks do not reconstruct them.

Bodies retain finite limits: Weinberg responses stay at 2 MB, the Squarespace
JSON feed is bounded at 8 MB, and Frederick GTFS archives at 20 MB. The private
venue batch is bounded at 48 responses/96 MB and transit at three responses/60 MB.
Body reads retain a deadline as well as the existing request deadline. These
are storage/transport bounds, not extra source calls or publication authority.
Review changed events, separate performances, school-show conditions, stop
coordinates and accessibility against their actual originals before publishing.

The historical `automated-pr-status-bridge.yml` is manual recovery only. Its
explicit attach and stale-failure modes and saved transport receipts remain
available, but it has no schedule or automatic CI caller. Synthetic API/legacy
greens did not establish eligibility: an earlier proof was rejected with
`required checks cancelled` after the native current-head runs were cancelled.
`workflow_dispatch` jobs cannot stand in for eligible native PR jobs. This native
path supplied genuine native required checks for the protected data-only merge
of PR #1544 on October 23, 2026 (`75cd522df1159d5530105a5ad4544232839e0c09`).
That release passed its rule evaluation and reached the public aliases. This
does not prove the approval API for a future held bot run: retain the exact
run evidence and owner-approval boundary above. Do not replay old generated
client files to recover publication.

See [GitHub's required-check guidance](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#checks-from-some-workflow-jobs-are-not-evaluated).

`bot/venue-native-refresh` is distinct from the old paid venue review branch.
Model-assisted venue work requires explicit manual `include_model_sources`.
Other pre-existing paid adapters retain their current caps, approval and
recovery holds. This change does not reset Apify fingerprints, grant Google
policy authority, raise provider budgets or provision services.

## Facts that may refresh

- An unchanged accepted schedule can receive a new observation only after a
  successful current source read. Published date coverage and expiry still apply.
- A failed library cohort leaves its bytes, observations and expiry untouched.
  Independent merchants can still refresh. The run reports partial collection.
- Individual changed/unparseable merchant sources keep their old approved
  evidence and a review hold. Repeated reads cannot approve a candidate.
- A complete native venue read may replace that source's inventory. Failed and
  unselected source inventories remain unchanged. Actual end times, separate
  showtimes, school-show qualifiers and cross-source recovery remain intact.
- A menu/order/reservation link must be an exact safe anchor on an eligible
  official source. Found anchors are not checkout or destination verification.
  Preserve classifier priority so the main menu precedes an individual section.
- A partial link crawl cannot prove an old deep destination is dead. Such a
  candidate is held privately; the complete prior public record and its old
  observation remain. Do not freshly stamp an unseen PDF or silently delete it.
- Images need exact place identity and owner permission or a supported license.
  Provider eligibility is not a successfully decoded image. Missing local bytes
  and remote availability are different states.
- Image rights, place identity and current appearance are separate checks.
  A catalog `reviewed_on` date, a successful download or fresh provider metadata
  does not establish when the photograph was taken or how the business looks
  today. Preserve known capture dates; missing capture or appearance evidence
  stays unknown. Do not copy a rights-review date into an appearance review.
  Today's business recommendation photographs require an explicit review of
  the exact place and image as a current representation. A held archive image
  must not unlock an unreviewed provider or inline-image fallback. Keep the
  useful business facts and category actions available without a photograph.
  Dated reference photographs used elsewhere retain visible reference context
  and their required source credits. Generic category artwork must not imply
  that a particular restaurant serves the pictured dish. Existing owned-photo
  permission does not itself verify present appearance. Known undated merchant
  reference images retain an appearance-unverified context without adding an
  owner credit or inventing a capture date.
- Owner-library imports are selected and visually reviewed, never a bulk
  assignment by camera GPS, search keywords or a nearby building. Keep rendered
  export/master hashes and source identifiers privately; ship optimized,
  metadata-stripped bytes with the exact owned place registry and places release
  stream. Preserve useful older frames in the existing detail gallery. Archive
  scenery does not establish current weather, events, services or opening hours.
  The owner permits these photographs without public credit or capture dates.
- Reviewed bundled City Hall and Mount St. Mary's photographs load before a
  provider fallback. Barbara Fritchie House retains its preferred accurate
  image policy using existing local licensed bytes. Source and license credits
  travel with the selected photograph; no new merchant image rights are inferred.
- The owner confirmed written data and attachment-photo reuse permission for
  `fc_recreation_locations`. Fourteen exact-place County attachments reviewed
  on October 24 are bundled with County credit and `Used with permission`.
  Private originals, attachment/parent identities, hashes and acceptance remain
  in the release evidence. Embedded private metadata was removed without
  changing pixels or color profiles. Capture dates are unknown. This accepts
  only those photo bindings: the broad adapter, remaining images and amenity
  facts retain their existing source gates and substantive review requirements.
  Every added local photograph must also pass `tests/wikimedia-image-host.spec.ts`
  against the actual Next image configuration. A bundled file or raw image
  decode alone does not prove that the app's optimized image can render.

The native merchant fetcher normally accepts at most 512,000 HTML bytes. The
exact enrolled Aleko's URL has a reviewed 1 MiB exception because its complete
official page was 773,517 bytes at enrollment. The registry owns that exception;
callers cannot raise it through a URL or command option. Every source still has
the existing deadline, body-read ceiling, no-redirect and no-retry policy.
Failed or changed evidence remains held for review.

Common Market's one exact official homepage has independent Route 85 and 7th
Street grocery bindings. Its shared contact card supplies ordinary store hours
only; separate cafe contacts do not establish cafe service hours, and no
holiday calendar is verified. Within one
collection run, those bindings reuse the same immutable response, observation
and hash. Each listing retains its own review/acceptance state. There is no
persistent page cache and no reused receipt receives a new observation.
Both bindings retain the ordinary 512000-byte limit and seven-day expiry.

Safeway's two exact Middletown and Walkersville pages use a reviewed grocery
disclosure shape. Require the primary GroceryStore identity, exact address and
phone, the labeled Store Hours button/wrapper relationship, seven complete
weekday rows, microdata and agreeing table/hero schedules. The complete week
starts collapsed behind the publisher's own disclosure. This is an explicit
source shape, not permission to trust arbitrary hidden fields. Pharmacy hours
are a separate service and never supply grocery days. Both sources retain the
ordinary native transport limits and seven-day expiry; no holiday calendar or
image reuse rights are inferred.

For a dated early closing, compare the grocery schedule in the store panel and
the page header. Both must give the same local date and hours. The visible
weekday row must mark the exception and show the same opening and earlier
closing time. Keep the regular hours for that weekday in the weekly schedule and the
early close on its own date. A pharmacy may have different hours that day.
Each location requires review against its own original page.

For Common Market’s 2026 Thanksgiving notice, the two stores share the dated
7am–9pm window on November 24 and 25 and the November 26 closure. The footer
continues to describe the ordinary week. A changed, duplicated or undated
conflicting holiday announcement needs review against the original page.

On Thanksgiving, a weekly schedule alone leaves the venue’s current hours
unconfirmed. A dated schedule or accepted exception can establish that day’s
opening or closure.

Food Lion's three exact Crestwood, Yellow Springs and Thurmont pages bind only
their primary GroceryStore identities and labeled Store Hours. Require the
reviewed exact name, address and phone, seven visible weekday rows, GroceryStore
microdata, and agreement with the table configuration and hero/core schedules.
The corporate Gift Card Sales Department FAQ week is support service and never
supplies grocery hours. Nearby teasers, pharmacy and deli schedules cannot fill
grocery days. These sources retain the ordinary 512000-byte cap and seven-day
expiry. No holiday changes or page/image reuse rights are inferred. Preserve
the original response hash and actual observation through review; registration
or successful collection does not accept evidence or establish publication.

## Reviewing groups of official listings

Source-expansion review may read at most 30 additional official public pages
and enroll eight carefully reviewed sources per day, as authorized on October
22, 2026. These limits are separate from existing scheduled native refreshes.
Failed reads and each separately reviewed redirect destination still count;
they do not authorize retries or transparent redirect following. Paid-provider
budgets, manual ledger limits and policy holds remain unchanged.

The existing native merchant owner supports reviewed cohort declarations in
`scripts/lib/merchant-hours-cohorts.ts`. Each binding names an exact slug,
source owner, official URL, name, address and phone. Shared daily contact cards
and location cards with agreeing visible and JSON-LD weekly hours are supported.
The latter has an offline twenty-branch regression; it does not enroll those
synthetic branches or grant authority to other websites. A source still needs
an exact entry in `MERCHANT_HOURS_SOURCES` and source-ledger review. Unknown
dates, admission cutoffs, service qualifiers, missing weekdays and conflicts
remain held unless their exact source adapter preserves an explicitly reviewed
display-only qualification. That qualification never establishes generic
Open now. Common Market is the currently enrolled shared-page cohort;
FCPL retains its independently reviewed nine-branch adapter.

Other reviewed merchant identities use the declarative `visible_weekly_contact_card`
shape: Firebirds Frederick, Fratelli's Middletown, Hinzi's Frederick, Hoffman
Brothers, Frederick Fudge & Ice Cream, Carriage House Inn and El Rancho
Walkersville. The current registry defines the native URLs and their independent identities;
two manual identities retain their existing observations and provider holds.
Mamma Angela uses that contact shape for its primary restaurant week; Monocacy
uses it for its separately qualified, display-only taproom week. The registry
and cohort declarations name every exact owner and its reviewed source shape.
Registration alone does not accept or publish facts. Complete primary weekdays,
exact canonical/name/address/telephone and agreeing repeated or matching
structured claims are required. Missing JSON-LD alone is not a rejection.

Carriage's lunch/dinner partitions must exactly cover public restaurant hours.
Hinzi's Germantown sections cannot supply Frederick facts. Fudge's five archived
posts pin each id, timestamp, href and normalized-text hash; changed entries and
old permanent, seasonal, recurring or ongoing closure wording stay held. These
bounds never discard an unknown closure merely because a post is old. The
existing native request/byte limits and seven-day expiry remain unchanged.

The scheduled native run preserves original merchant HTML and an index of
actual observations, hashes, exact member slugs and failed/manual-skipped
outcomes in the separate authenticated
`official-hours-review-evidence-<run>-<attempt>` artifact, retained seven days.
The index records the exact source revision when available. Its
`collection_complete` flag means every registered native URL has an attempt
outcome, not that reads succeeded or facts were approved. It is false for an
incomplete collection. No new requests or retries are made to create evidence.
Raw pages never enter Git, generated client datasets or the publication
allowlist. Preserve useful older pending evidence privately before expiry.

Review multiple pending candidates offline from a current artifact:

```sh
npm run --silent review:official-hours-batch -- --template > /private/path/review-plan.json
npm run review:official-hours-batch -- --plan=/private/path/review-plan.json
npm run review:official-hours-batch -- --plan=/private/path/review-plan.json --apply
```

The template starts every candidate at `hold`. For each accepted member,
substantively review its identity, complete schedule and notices, then set
`decision` to `accept`, supply the original local HTML `evidence_file`
(relative to the plan or absolute), and write a `review_note`. The plan pins the
exact input artifact hash plus each candidate's source URL, hash and actual
observation. Execution replays the source parser against the original bytes;
it never fetches a page or alters the observation. A stale, mismatched,
incomplete or expired accepted member rejects the whole batch. Held and
unselected records retain their complete prior evidence. Apply is explicit;
dry-run is the default. The collector and batch reviewer share an exclusive
commit lock and refuse a changed baseline, existing lock or older staged file.
Do not reset a lock to make a run succeed.

This command changes only the merchant evidence artifact. Reconcile onto current
main, rebuild affected client artifacts, promote only the places release stream,
and use the normal required review, GitHub checks and production verification.
`build:client-places` also classifies the newly written client catalog into
`copy-scores.json`. Place publishers carry this exact derived file, protected
by the places stream and checked against every client slug. Unchanged
classifications retain their computation timestamp. This inventory does not
approve descriptions, hours, image rights or any other source fact.
It does not merge a PR, run a provider or bypass a release gate. Batches reduce
repeated code and review operations; they do not turn unverified candidates
into verified schedules or expand any source/request/provider budget.

Sweeties by the Creek uses the contact block for 50 Carroll Creek Way, Suite
120. Its visible Hours block spells weekday spans with “through”. Only this
binding treats that word between weekdays as a range. Separate date limits,
holiday notices, changed contact fields and incomplete weeks require review.

Delaplaine's exact homepage supplies public gallery hours only. Its Plan Your
Visit and footer schedules must both be complete and agree with the exact
Frederick address and contact. Class and event times cannot fill a missing
gallery day. The Third Space Open Studio event links to its own program page
and gives a recurring Saturday session conditional on the center being open.
Only that exact program paragraph is excluded from the gallery closure check.
Conflicting copies, hidden hours, other closure notices or an unreviewed
admission cutoff require review. This source uses the ordinary 512000-byte
native limit and seven-day evidence window; no holiday hours are inferred.

Matsutake Sushi & Steak identifies its Frederick restaurant in its introduction,
two telephone links and one embedded map marker. The native parser decodes the
marker address from the retained HTML and matches 5225 Buckeystown Pike,
Frederick, MD 21704 and 301-631-5060. It makes no map request. The restaurant's
Opening hours section gives the ordinary restaurant week used by Open now.
Weekdays have separate lunch and dinner periods with a closed interval between
them. Saturday and Sunday each have one continuous period. A second location, an incomplete week,
competing hours or changed reservation conditions require fresh review.

K-town TakeOut publishes its full week beside the address at 325 W. 7th St.
Its native adapter checks the canonical homepage, business name, address and
merchant-specific ordering link. The page explicitly lists Sunday as closed.
A second location, conflicting schedule or special-hours notice sends the
observation to review. Telephone verification requires separate evidence.

### Qualified venue, dinner and taproom schedules

The National Museum of Civil War Medicine, The Tasting Room, Hootch & Banter, Isabella’s Taverna & Tapas Bar and Monocacy Brewing Company
have exact daily source owners in the same native collector. Their complete
weeks carry `qualification` with an explicit `scope`, readable `label` and
condition `note`, and `usage: display_only`. These schedules are useful visit
information, but never drive generic Open now, open-only search or recommendation
eligibility, admission availability, or SEO opening hours. Report this coverage
separately from schedules that can establish current visitability.

The museum adapter binds only the Frederick location card at 48 East Patrick
Street. It keeps gallery last admission at 4 p.m. separate from the 5 p.m.
closing time and never borrows the Washington museum's schedule. The Tasting
Room adapter reads labeled dinner periods and explicit Sunday closure; happy
hour and bar times cannot extend that week. Hootch & Banter retains dinner
periods separately from weekend brunch, the kitchen gap, late bar service and
upstairs private events. Neither restaurant's dinner schedule becomes a claim
that its whole venue is open or closed. Monocacy's exact labeled taproom week
also remains display-only; it cannot establish brewery operations, tour
availability or generic Open now. Its shared-PM typography is enabled only
by the reviewed contact-cohort declaration, never by page text or a CLI flag.

Isabella’s lists dining hours at 44 N Market Street. Its bar stays open later
on Friday and Saturday, and its separate weekend brunch ends at 3 p.m. The
dining table preserves Monday’s closure and each service’s stated limits.
The canonical page, restaurant name and full street address identify the
location independently of any ordering links. A dining week that reaches
Thanksgiving, Christmas Eve, Christmas Day or New Year’s Day requires a
dated review. That check does not establish a holiday closure.

Mamma Angela's complete primary week uses the same contact-cohort parser with
explicitly reviewed word ranges. Both new owners require exact street, town,
postal code and telephone identity, visible complete weeks, outside-notice
checks and authoritative replay. Enrollment does not accept hours, contacts
or photographs, change a capture date, or grant page/image reuse rights.

Museum and Hootch source conditions name annual closures without observed
calendar dates. A weekly evidence window spanning one of those boundaries is
held for a separate dated review. Calendar calculations only detect that hold;
they never publish a fabricated exception. Unknown notices, changed conditions,
duplicate or hidden disclosures, incomplete weeks and conflicting source facts
remain blocking. No qualification may launder unresolved contradictions into
verified hours.

Every qualification travels with the exact original source bytes, hash, actual
observation and seven-day expiry through candidate replay, explicit acceptance,
public client rebuilding and production verification. An old capture never
receives a new observation. These source enrollments use the existing
512000-byte native cap and transport policy. Paid budgets, source-review limits,
provider holds and image licensing rules remain unchanged.

## Bounded manual hours evidence

The ordinary native collector must not request a manual-owned source or create
a failure solely because it intentionally skipped that transport. It carries
the exact approved row and any existing hold unchanged. The original observation
and expiry still determine whether users see current hours.

Before an explicitly authorized manual read, check the existing Firecrawl credit
balance and the established private ledger, then reserve an attempt:

```sh
npx tsx --tsconfig tsconfig.json scripts/manual-merchant-refresh-budget.ts --ledger "$RADIUS_MANUAL_CREDIT_LEDGER" --check
npx tsx --tsconfig tsconfig.json scripts/manual-merchant-refresh-budget.ts --ledger "$RADIUS_MANUAL_CREDIT_LEDGER" --reserve=sumittra-thai-cuisine
```

The ledger must already exist outside a Git worktree. The tool has no initialization,
reset, increased-cap or provider-execution option. Missing, invalid, locked or
uncertain history stops the paid read; pending and failed attempts still count.
Keep the reservation, exact source/final URL, fresh-fetch result, actual response
capture time, source hash and reported credit use privately. Do not commit account
balances, raw merchant pages, provider credentials or credit ledgers.

Use plain HTML retrieval only: no search, crawl, agent, model JSON extraction,
browser actions, enhanced proxy, retry, top-up or additional service. This manual
merchant lane does not reset or unblock Source Watch, Tavily, Apify or Google holds.
New or changed facts still require source review and explicit candidate acceptance.

Curious Iguana's ordinary Saturday closes earlier than First Saturday. Its
ordinary-week evidence ends before that New York midnight, and collection on
First Saturday is rejected until a dated extension can be represented. Do not
use an early-closure exception to invent a later closing. Avoid repeated reads
when this known boundary, rather than evidence age, limits the horizon. Sumittra's
Sunday/holiday wording supplies ordinary weekly hours only; it does not establish
an independently verified holiday calendar.

## Whole-catalog evidence

Run `npm run audit:listings -- --output-dir /private/tmp/radius-listing-review`.
The report refuses an invalid release file or a mismatched canonical public
catalog. JSON contains exactly one row per public slug on the report day. A
place whose status review lapsed or whose season ended since the last rebuild is
left out, as it is in the app. Each row has:

- Current, stale, review-required or unknown hours and the actual evidence horizon.
- Owned, licensed local/remote, provider-eligible or missing image plans.
- Missing contacts, source candidates and concrete next actions.
- Town/category totals that reconcile to the full public denominator.
- Exact reviewed data version and git revision. Served deployment, remote-image
  decoding and contact ownership remain explicitly unverified by this report.

The daily diagnostic artifact lasts 30 days. One listing exception issue tracks
expired accepted official evidence, source/promotion holds, missing bundled
images or an unverifiable report. Unknown inventory remains visible as product
debt. Identical failure fingerprints do not create repeated issue edits.
Recovery requires committed-source status and complete version, scope, row and
image-total evidence. Local reports label uncommitted work as a working-tree
draft; its git revision identifies the base, not a published release.

Native commerce observations also have a separate 30-day artifact with selected
slugs, successes, failures and held candidates. It contains no secrets or raw
page bodies. The public publisher accepts only its established allowlist;
diagnostics never become a public fact by being uploaded.

The official-hours publisher compares generic website and OpenStreetMap records
with the commit used for collection. A changed source identity, weekly schedule,
coverage, or per-listing observation or expiry requires review even if catalog
counts are unchanged. A file generation timestamp alone can change without
renewing any listing.

The scheduled website collector carries forward the complete previous record
and its original timestamps for skipped listings, unsuccessful attempts, and
matches that exceed the evidence budget. An expired record carried forward this
way keeps its original expiry. When the collector captures a fresh matching
page, it can propose a renewal with a new observation time and expiry. The
renewal requires review before publication. Writers share a collection lock
and compare the exact input file before replacing it.

For new runs, the private `website-hours-review-evidence-<run>-<attempt>`
artifact lasts seven days. It uses the existing page requests. The collector
retains up to 16 MiB of gzip-compressed original bodies for established
schedules, ordered by earliest expiry and slug, and another 2 MiB for new
matches. Each response is still bounded at 3 MiB before compression.
The request journal records fetch failures, non-HTML responses, incomplete
reads, invalid UTF-8, unmatched pages and exhausted storage. Each successful
capture pins the listing identity, requested and reported final URLs, redirect
flag, status, observation time, raw byte length, SHA-256 and proposed schedule.
Credential-bearing or unrecognized query URLs are withheld. Interrupted runs
can leave a journal and bodies before the complete index exists.

For offline review, verify the Actions run, attempt, revision and archive
digest. Require the completed index, its `index.sha256` checksum, the recorded
journal checksum and the exact official-hours output whose website file
matches `proposed_output_sha256`. The index seals the proposed bytes before
the collector compares and writes the source file. A sealed proposal alone
cannot establish that the write succeeded. Decompress the selected original and compare
its bytes and digest before replaying the parser. Review the location, all seven
days, notices and any service conditions before accepting the observation.
Earlier captures keep their original evidence limits.


### Reviewing scheduled OpenStreetMap hours

The official-hours job retains each Overpass response body it reads in
`osm-hours-review-evidence-<run>-<attempt>` for seven days. Download the
authenticated artifact and verify its digest, run, attempt and source revision.
Use the complete response's endpoint, POST query, observation clock and SHA-256
from `index.json`. Verify the recorded hash of `match-inputs.json`, which
contains the actual place identities and geometry used at collection. At the
pinned revision pass the retained JSON's `elements`, original clock and these
inputs to `buildOsmHoursArtifact` in `scripts/refresh-osm-hours.ts`.
Check the serialized result against the bound `src/data/places-osm-hours.json`
hash. Review each listing's OSM type, ID, coordinates, identity tags and
schedule before accepting it. If a mirror fails and a later mirror returns a
complete response, use the bound response for review and retain the earlier
attempt for diagnosis. If the run finishes without a complete, bound response,
keep the previous clocks. Earlier runs without originals remain unavailable.

### Reuse captured official pages before requesting more

The commerce owner preserves each complete original response before extracting
anchors. Its separate authenticated
`official-commerce-source-evidence-<run>-<attempt>` artifact lasts seven days
and contains the original bytes, exact source URL, actual per-page observation,
SHA-256, source revision and canonical identity context. Successful originals
survive a missing-anchor response, failed follow page or prior-destination hold.
New captures also retain the response URL reported by the transport; a missing
value remains `null` and is not inferred from the requested URL. Earlier
artifacts without this field are unchanged and do not gain a new observation.
The private hours handoff includes the reported response URL when available
and marks older or missing values `unknown`; the compact intake does not copy
it. Reviewers still authenticate the original index and source bytes. A
reported matching URL alone does not approve facts.
The compact outcomes and held intake candidates remain in the 30-day diagnostic
artifact. Preserve useful pending evidence privately before raw-artifact expiry.
These artifacts add no page requests, rendering, models or paid providers.

Intake is a candidate extractor, not a second publication owner. An exact
JSON-LD identity, complete week or image URL is still held for review. Missing
weekdays do not mean closed; corporate, dinner, brunch, bar and holiday hours
cannot be substituted for the business's complete schedule. A scraped image
URL supplies no reuse rights. Expected held intake states do not block valid
commerce work for that source, and a failed source must not erase another
source's accepted record.

Review already-captured evidence before spending additional source reads. For a
new identity, inspect the original page and enroll only a supported reviewed
source shape with its exact identity and source ledger. Existing
`jsonld_weekly_location_cards` cohort declarations reuse one parser across
independent bindings; they still require agreeing visible hours and JSON-LD.
Replay the original bytes through that enrolled parser, then use the existing
held batch plan and explicit acceptance procedure above. A new enrollment must
join the daily official-hours owner. Commerce's 30-day rotation cannot renew
seven-day accepted hours, and intake must not silently change that cadence.

The offline connector pins the original index revision and explicitly selects
one response hash per listing. Its default is a read-only preview:

```sh
npm run stage:official-listing-hours -- --index=/private/path/index.json --source-revision=<captured-full-sha> --select=<slug>@<original-response-sha256>
```

After reviewing that preview, the same command with
`--output-dir=/private/new-handoff --write` creates a new private directory with
selected original pages, `pending-merchant-hours.json` and `review-plan.json`.
It never edits the approved repository artifact. Use the existing
`review:official-hours-batch` command with `--artifact` pointing at that private
pending artifact and `--plan` at the held plan. Existing enrolled parsers remain
the authority for their reviewed formats, including visible-only and microdata
sources; generic JSON-LD discovery is not an additional gate. Older captures
and equal-time conflicting hashes cannot replace newer accepted, pending or
failed-source observations. A captured revision may differ from current main,
but must match its own index and selected original records.

## Serialized review and publication

Before delegating external source research, pass the owner's remaining local-day
page-read, enrollment and provider allocation to every agent. Keep one shared
accounting record, including failed requests and returned cached-page evidence.
Truncated or uncertain counts are unknown; stop additional reads rather than
infer spare capacity. An explicit bounded owner exception authorizes only its
named extra attempts and never resets a ledger, raises a paid cap or renews a fact.

The commerce and business-info collectors share a business-info run lock in
the Git common directory before starting provider work, so cooperating linked
worktrees cannot run them simultaneously. They also keep the per-checkout
lock, which protects against an older participating writer in the same checkout.
A held lock or prior staging file stops
the run; do not reset it to force a refresh. On a write conflict, the helper
keeps an unaccepted derived candidate and its transaction receipt privately.
The hosted producers make a best-effort upload on ordinary job failure; a
cancelled or lost runner may not upload it. Successful local commits also keep
a private transaction receipt. These receipts are not original paid-provider
responses or source acceptance. A crash can leave a shared lock behind; that is
an unknown outcome requiring investigation, never an automatic reset. The
cooperative lock does not cover independent clones, older writers in other
worktrees, nonparticipating writers or GitHub; the protected current-main and
publisher-day requirements remain separate.

The daily Codex upkeep pass reviews the existing native-source updates, then
processes them one at a time. It must preserve older pending source candidates
from authenticated diagnostic artifacts rather than overwrite them blindly.
A still-current source receipt may be reconciled onto current main, rebuilding
the client models and `src/data/releases/places.json`. Never copy an old
generated client set or release file over newer reviewed data, restamp a
retained source, or rerun a paid collector just because its branch is stale.

Keep the existing enrichment snapshot compact when writing it. Whitespace
expansion can exhaust the tracked repository budget even when no source facts
change. Compacting bytes must preserve every parsed value and observation and
requires the normal places-stream digest refresh; it does not renew evidence.

Normal `verify` and `style-lint` remain required. Vercel owns the normal build
from merged main. Confirm the exact deployment, public aliases and relevant
mobile flows before reporting an update as live. Do not deploy the same SHA
again or start duplicate production canaries.

The Codex review pass needs its execution host available and consumes Codex
account usage. GitHub collection continues independently. If review cannot run,
new or conflicting facts stay held; accepted evidence expires honestly.
