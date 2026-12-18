# User-first interaction contract

Frederick Radius has many capabilities, but people should not have to choose a
tool before they can get an answer. Product surfaces organize those
capabilities around the task a person is trying to complete.

## Actions, scope and return paths

Give the action that advances the current visit the strongest emphasis. Name the
provider on an outbound event listing and the mapped destination for directions.
A fixed section link names the section. Browser Back and the shell’s Back control
restore the actual origin. A link to more details within Radius uses an internal
navigation arrow. The home link has one accessible name across all destinations.

Live information includes its observation time and source. A missing value keeps
its recovery action available. Filters with several independent choices keep a
draft until the visitor shows the results. Cancel discards the draft. Shortcuts
outside that panel apply immediately. Removing an individual choice retains the
other filters and location scope.

## Permanent destinations

The mobile navigation keeps four stable destinations:

- **Today** answers what is useful now.
- **Map** answers where something is and what is nearby.
- **Events** answers what is scheduled.
- **Saved** holds what the person chose to keep.

The shared phone header uses two rows. The Charcoal masthead holds the white
Ripple and Frederick Radius name alongside labeled Find and More actions where
they apply. In the paper-toned strip beneath it, the area control names the current scope. County status always shows its name and
the countywide state, even when the visitor has selected one town. A clear
report reads “Clear in checked feeds.” Both rows work in dark appearance.
Tablets and laptops use a single row. On deep pages, Back returns to the
visitor’s previous context.

An ordinary primary-tab tap resumes that tab's last safe root URL and reading
position in the current browser session. Reselecting an active root keeps the
current task. Direct and shared links, modified clicks and new-tab navigation
retain their explicit destination. Tab memory is bounded and does not store
account details, notes or arbitrary return paths. It does not own the area: a
resumed tab opens in the current shared area (see Location). Private Map search and Events
search/view state stay in document memory and are restored only for an explicit
tab return; they do not become a new persisted search history.

Ask, search, category matching, and tool routing share one request doorway.
The system decides which capability handles the request. The person does not
choose between "search" and "AI" first.

A confirmed complete place name leads with that place and its actions.
Incidental words inside the name must not add a category shortcut above it or
change what Enter opens after retrieval. Same-name branches retain their normal location scope and ranking;
requested features, hours and event searches keep their own constraints.
A terminal question mark on a name may probe the same catalog, but only a
confirmed exact place name can turn that question into a direct lookup.
Pending or unavailable retrieval submits the complete question to Search; a
completed nonexact lookup retains the complete question for Ask. Simple requests
such as “I need pizza” use the existing category search without a reasoning round
trip; extra time, access or compound constraints are
never discarded to obtain that shortcut. Subtype requests keep their actual
catalog matches instead of a broader directory shortcut. Pizza uses the existing
pizza filter, including the selected town.

## Location

Every location-aware answer states its scope as **Near me**, **Whole county**,
or a named municipality. Those three are the names for the area, and an unset
area reads as **Whole county**. Two older surfaces do not use them yet and
are being retired with their choosers: the map dock's Where pane ("County"),
and the short form "County" where the narrow header chip and Ask's composer
chip cannot fit "Whole county". A
location request must explain the benefit before the browser permission
prompt appears. Declining location always leaves a working county or town
fallback.

The area is one shared value. The target, by owner decision on 2026-11-11, is
that the header area control is the only place to change it. Today that is
true of the header control, Today's area select and the list-page ScopeBar,
which all write through `commitLocationScope`: it stores the value and then
updates the current page's own `?in=`. The in-page choosers on Search,
Events, the map dock and Ask still write the value directly. They are being
retired onto the header control; until then, do not add another.

/nearby reads the header's area and has no chooser. Its only area writes
are two escapes, and both go through `commitLocationScope`: "Search the
whole county" when a town has no match, and the precise-location row, which
appears only in Near me (or an unset area) and asks for the device fix that
Near me needs. In Whole county the page shows no location row, because the
header is where a visitor switches to Near me.

A nearby answer list says the order it shows, in a complete sentence, before
any count. When a trustworthy origin exists (a device fix or a chosen town),
close by wins over confirmed open: a confirmed-open place never sorts above
nearer places, a confirmed closure sorts after usable choices, and each row
marks hours Radius can state ("Open until 9pm", "Closing soon", "Closed").
Unknown hours read "Hours not confirmed" inside the row's muted line. Open
now is a top-level chip beside the list, not a sheet choice. When it finds
fewer than three confirmed-open places nearby (about three miles of a device
fix, or the chosen town), the nearest places stay listed under one plain line
that says so and, with a device fix, how far the closest confirmed-open place
is. It never leaves one far result with nothing after it.

Find names the area it actually searches, in its field and on every answer.
With no area chosen, the search endpoint ranks around a location the browser
has already shared, so Find says "near you" in that case. When a near-me
question has no usable location, the answer says so and names the area it
fell back to.

Tab memory never restores an old area. Returning to Today, Map or Events
through the tab bar opens the remembered filters in the current shared area,
and a map camera remembered under a different area is not restored.

The map must not expose two controls that change the same location state.
Recenter, scope, and the location readout must agree.

Today keeps active civic warnings first. The dashboard pairs a Frederick archive
photograph with the Eastern date and the actual forecast. Daily highs and lows
use available NWS data, with the source and issue time behind the forecast
control. Calculated sunrise and sunset remain usable during a forecast outage.
The time slider previews light and choices for this Eastern day. It handles
both clock changes, has a keyboard equivalent and returns to now in one tap.
It never advances vehicle reports, weather, opening hours or saved event clocks.

Today keeps travel under Getting around. The downtown walk and parking come
first. The third link opens the bus map and MARC trains. These links do not
prefetch another page. Route geometry and vehicle controls belong on Transit.
Compass keeps routine bus activity out of the main recommendation. Road
incidents and serious conditions still take precedence over events.

A parking link opens at garage scale downtown unless a coordinate or town was
specified. A failed map still links to the downtown garage directory. Place
shortcuts filter pins and the list together. Clearing a shortcut preserves the
town, position, and any existing search. A saved loop keeps its full set of
stops while the list is filtered.

Event directions lead with walking and driving when the venue is confirmed.
A linked garage includes the walk to the venue and a way to find the car
afterward. Riders can expand bus and train details, including service changes.
A phone keeps the transit map separate from route details. A tablet or desktop
with enough room places the related views side by side.

Saved reads personal items when opened. Focusing a tab or canceling a press
must not send device history. A saved stop beside other plans stays quiet until
the rider expands it. Welcome only records preferences on completion and never
populates Saved. Skipping setup leaves existing choices intact.

A confirmed start can anchor dinner before a show. Reserving the entire show
in a plan requires a publisher-supported end. A rounded travel estimate cannot
confirm that a visitor is at a destination.

Picks use the existing event snapshot and approved place imagery. A town
gets only matching results. A missing recommendation leaves the area actions
available. The Frederick cover is county context, never a claim of current
conditions or of the visitor's location. The local guides below the dashboard
retain the named destinations, verified photographs and scoped actions.
Find and area selection stay in the header with the native town picker,
location opt-in and permission fallback.

Photo choices, the current recommendation and saved places share one connected
Today journey before the event list. Save is a separate control beside the
destination, never nested inside its link. Confirmed additions become visible
in the compact saved preview even when older saves exist; saving never removes
the tapped photo. Saved membership does not imply that a place is open, and
unknown or closed hours never hide a person's saved destination. The preview
uses a bounded lookup and keeps the full Saved destination available. Passive
Today arrival reads do not import unrelated device saves into an account.
The closed category browser does not initialize its saved-taste readers until
the person opens it or follows a link that explicitly restores a category.
Closing it after that preserves the current selection.

Named merchant photographs still require an exact-image current-appearance
review; permission or a dated reference image alone is insufficient.
Unreviewed business photographs do not lead Today recommendations or trigger
a provider fallback. An inbound link's URL scope wins over a saved scope, and
Back preserves the original query and section. The app's own tab memory is
not an inbound link and never replays an old `?in=`. Image failures keep the named action usable.
Required photograph credits remain outside the destination link, with usable
touch targets. Today's events have one heading rather than an extra chapter
label before the same results.

Place sheets keep Directions, an exact reviewed Menu when available, and one
Save beside the place identity, ahead of optional galleries, aerial context and
upcoming events. The existing validated action resolver still owns destinations
and labels. The action row remains inside the sheet, with scrolling space for
focused content beneath it. Short phone screens and enlarged text must retain
usable actions and a separate reachable Close control. Source observations,
photo identity and required attribution are unchanged by layout changes.

## Weekend events

Find, Search and the Events date picker use the same Frederick weekend.
“This weekend” runs from Friday at 5 PM until Monday at midnight Eastern.
“Next weekend” selects the following Friday through Sunday. Events records
that Friday in `?lens=weekend-YYYY-MM-DD` so a shared link, Map or Back
keeps the exact dates even after the week changes. A specific day takes
precedence. Admission and area filters apply to both the list and its map.

## Map

The map is an answer surface, not a layer manager.

- Common tasks apply immediately and close their chooser.
- Advanced data layers stay behind one secondary control.
- Search does not move the camera until the person selects a result or submits
  the query. A submitted search (typed, or arriving as `?q=` or `?intent=`
  without a `c` camera) frames its leading results once, through
  `useSearchResultFraming`. A dock filter chip never moves the camera, and a
  pan or zoom made after the submission cancels the framing.
- A link from a place opens the map with that place selected and framed above
  its card (`mapPlaceHref`, `/map?place=<slug>`). A place or event in the
  arrival URL takes precedence over Near me fitting and the cold-open smart
  default.
- Every distance says what it is measured from: "from you" for the device fix,
  "from map center" without one, or the selected place, venue or map spot it
  describes. A group of distances from one selected spot may name that origin
  once above the group, as the spot peek does. The resting Map panel is the
  one list that measures from the map center even with a device fix, unless
  the area is Near me; it labels its distances the same way.
- A task returns a small ranked set of candidates, not pins alone.
- A selected result opens one complete mobile surface.
- Browser Back closes that result before it leaves the map.
- Camera, scope, filters, and query survive the close and return journey.
- Empty coverage says what Radius knows and offers the nearest useful fallback.

Once someone chooses an area, the resting Map panel shows one place in that
area. It leads with the nearest place that has an approved local photograph.
When none has a photograph it shows the nearest place with its category icon.
Opening the list puts all places in distance order. Distances use the committed
map center unless the person has chosen Near me and supplied a location.
Opening a place keeps the map in position for the return to the list.

## Transit

Transit opens with the Frederick route map and a direct path to My stop.
The official route shapes remain useful if live reports fail. A route preview
follows the selected published pattern and never substitutes for a GPS fix.
The selected route and vehicle can be shared in the URL. Vehicle positions
use one shared poller. An expired report cannot support a live marker.

The stop view keeps the rider's selected stop and arrival first, with a way
to change or save a stop. Arrival detail shares the same selected-stop
snapshot. The detailed bus and MARC map opens by request or through a
validated Track or Show stop action. The latest exact intent survives a
deferred map load when device storage is unavailable.

Getting there opens the City's walking infrastructure at the Transit Center,
regional bikeways, Maryland commuter lots or traffic information. These are
agency inventories and reports. Check closures separately with the publishing
jurisdiction. A mapped path alone cannot establish step-free travel.

On a phone, a stop preview uses the shared bottom sheet and one arrival reader
instead of a bubble clipped by the map. Its presentation stays stable through
rotation. Close, Escape and native Back dismiss its single temporary history
layer and return focus to the stop marker. Use this stop waits for history and
sheet focus cleanup before selecting the exact stop and returning to My stop.
Desktop stop previews retain the map popup.

Zoom and contextual reset operate on the existing map instance and keep the
selected route, stop and rider URL. No second location control or automatic map
reload is needed. Vehicle detail shows the reported ETA without inventing a
percentage of the journey completed.

A representative route schematic is not a directional itinerary or an exact
remaining-stop count. Delayed or unavailable vehicle reports lose live cues
and estimates; official schedules remain available.

## Progressive disclosure

Only one overlay may own the screen. Sheets do not open another sheet for the
same decision. Directories and raw inventories stay behind a deliberate
secondary action. Unavailable readings and empty modules do not take primary
space.

Events filters own one reversible browser-history layer. Back first dismisses
the filters and restores the trigger while preserving the edited selections,
query and results context. Done, Escape and close controls consume that same
temporary entry once. A subsequent Back can leave Events normally; an explicit
different-page navigation must not be rewritten by a late filter dismissal.

## Mobile acceptance checks

- A common need can reach a useful answer within two actions after location
  setup.
- Every interactive target is at least 44 by 44 CSS pixels.
- Labels remain understandable at 320, 375, 390, and 430 pixels.
- Back, Escape, and close controls restore focus and the originating context.
- Reduced motion, keyboard operation, and screen-reader names remain part of
  the same interaction rather than a separate fallback experience.
