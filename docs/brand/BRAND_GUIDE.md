# Frederick Radius brand guide

Version 2.0 - Frederick Radius Brand System - November 29, 2026

This is the source of truth for Frederick Radius. It applies to the product, social posts, presentations, printed material, app icons, and partner handoffs.

## The idea

Frederick Radius should feel like it was made by someone who knows the county
and checks the facts. Keep the tone useful and matter-of-fact. Do not borrow the
voice of tourism advertising or government.

The Ripple begins at one point and reaches beyond the frame. It represents a person standing somewhere in Frederick County and the useful things within reach.

The canonical tagline is:

> Frederick County starts where you are.

The plain-language description is:

> Current local information for Frederick County, organized around where you are.

Use `Frederick Radius` as the name. Use `Radius` only where an operating system or small control requires a short name.
Use `Frederick Radius Brand System` for the identity and interface system in
guides, handoffs, and governance. It is not a second public-facing product
name.

## Logo

The Ripple is the only primary mark. Do not replace it with initials, a location pin, a target, or the retired circle-and-dot mark.

### Optical sizes

| Rendered size | Version | Rule |
| --- | --- | --- |
| 48 px and larger | Three arcs | Primary mark, app icon, lockups, hero artwork |
| 24-47 px | Two arcs | Product header and other compact UI placements |
| Below 24 px | One arc | Favicon and notification badge only |

Clear space around the mark should be at least the radius of its inner arc. Never stretch, rotate, outline, crop into a different shape, or add a second symbol.

### Primary lockups

- The shared masthead uses the existing white reverse two-arc Ripple and one-line `Frederick Radius` wordmark in Libre Caslon Display on Charcoal. On phones, the upper row holds the name and the labeled Find and More actions where they apply. A paper-toned strip below shows the selected area and a link labeled County status with its current state. Keep the full wording “Clear in checked feeds” visible when the sources support it.
- Tablets and laptops use one row. Deep pages keep their Back control. The same hierarchy applies in light and dark appearance. More opens the tool directory and appearance controls.
- The tagline lockup adds `FREDERICK COUNTY STARTS WHERE YOU ARE` below the wordmark.
- Use the Deep Coral mark with the Charcoal wordmark on light surfaces. Use the White reverse lockup on Deep Coral, Catoctin Forest, Charcoal, or photography with enough contrast.
- The app-icon tile is for launchers, avatars, and app-store use. Do not put the tile inside the normal product header.

Editable marks and lockups are in [`public/brand`](../../public/brand). Each source SVG has a matching PNG export.

The color keys `brick`, `cream`, and `ink`, and existing `*-brick` / `*-cream` asset filenames remain compatible aliases for Deep Coral, White, and Charcoal. They do not retain the former palette. Regenerate and review assets before using version 1.4 artwork; changing this guide alone does not update or publish exports.

## Color

### Recognition system

| Token | Hex | Use |
| --- | --- | --- |
| Deep Coral | `#C34335` | Logo, brand frames, accents, and the base tone for links and primary actions |
| White | `#FFFFFF` | Main page ground and reverse artwork |
| Charcoal | `#22221F` | Primary text, high-contrast controls, and export frames |

Deep Coral, White, Charcoal, the Ripple, and owned Frederick photography are what make a
surface recognizably Frederick Radius. Deep Coral and Charcoal pass WCAG AA for normal
text on White. Keep this recognition system stable across Today, Ask Radius,
the map, All tools, Live conditions, Beer, campaigns, and platform surfaces.

In the product's light appearance, link text, the focus ring, and the filled
primary action use the darker pressed coral token `--app-brand-press` (links
reach it through `--app-link`), not `--app-brand`.
Reuse the shared `Button`, `Pill`, and `--app-link` token instead of filling a
new action with `--app-brand`. The pressed coral is a product token and is not
part of the canonical `BRAND.colors` contract, so this guide refers to it by
token name only. `npm run build:brand` rejects any six-digit hex in this file that is not
in the contract.

### Functional data colors

| Token | Hex | Use |
| --- | --- | --- |
| Catoctin Forest | `#315A43` | Parks, trails, terrain, and small positive or open signals |
| Creek | `#285D73` | Civic, map, transit, and data information |
| Plum | `#7E2C6F` | Limited arts, culture, and editorial accent |
| Ochre Amber | `#C58A32` | Live, caution, sunlight, or a Beer selection and flagship fill with Charcoal on top |
| Ridge | `#3F5E8F` | A limited supporting data accent |

Functional colors organize a real topic or state. They do not create separate
sub-brand palettes and must not replace the White, Charcoal, Deep Coral, and Ripple
shell. Catoctin Forest belongs to outdoor content and small positive or open
signals. Creek is a utility color rather than another page identity. Ochre
appears when it means live, caution, or sunlight. Beer is the deliberate
product exception: Ochre can mark an active taste control, a flagship beer, or
beer and brewery metadata. It still does not become the Beer page ground or a
decorative yellow theme.

### Working colors

| Token | Hex | Use |
| --- | --- | --- |
| Surface | `#FFFFFF` | Sheets, menus, and fields |
| Inset | `#F4F4F3` | Quiet inset surfaces |
| Border | `#E1E1DD` | Hairline rules between rows and sections |
| Control border | `#818178` | Form boundaries that must meet 3:1 contrast |
| Muted Charcoal | `#62625C` | Secondary copy on White |
| Amber text | `#925E16` | Text-safe Amber on White and in Beer controls |

### Dark appearance (Obsidian Studio Dark — Default Product Mode) & Editorial Daylight

| Token | Hex | Use |
| --- | --- | --- |
| Dark canvas | `#090A0C` | Obsidian Studio Dark product & map ground |
| Dark surface | `#111317` | Elevated sheets, command deck, and menus |
| Dark interactive | `#181B20` | Interactive rows and tactile controls |
| Dark ink | `#F5F5F3` | Primary text |
| Dark muted ink | `#A6AAB4` | Secondary text |
| Dark border | `#262A33` | Solid fallback for 1px hairline separators |
| Dark control border | `#8E94A0` | Essential control boundaries |
| Dark link | `#FF7849` | Links, selected text cues, and focus rings |
| Signal Vermilion | `#FF4F17` | Active pin, ring, and primary spatial signal |
| Instrument Amber | `#F59E0B` | Live telemetry and closing-soon indicators |
| Daylight canvas | `#F6F5F1` | Editorial Daylight warm alabaster ground |
| Daylight ink | `#111111` | High-contrast Editorial Daylight ink |

Dark ink, secondary text, and links meet normal-text AA on both dark grounds.
Dark control borders meet 3:1 on both. Use Dark canvas text on a filled Dark
link action; white text on that light coral is not approved. Decorative borders
are not sufficient as the sole visible boundary of a control. Keep semantic
status words and icons; the light semantic colors are not approved as small
text directly on dark grounds. Use theme-readable text with the appropriate
status tint or marker.

## Typography

The product uses System sans: `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`.
It uses fonts already present on the device; it does not download a new family.
Product titles, text, controls, source notes, and tabular data use this stack.

### Print and exported brand assets

Public Sans remains the installed print/export text family. The kit includes
its variable upright and real italic files, weights 100 through 900. Keep most
text between 400 and 700. Its presence in a brand asset does not mean the
product runtime is using Public Sans.

Libre Caslon Display Regular sets the header wordmark, the single photographic
cover story headline on Today, and selected specialty guide headlines. All other
product titles and all controls, captions and data use System sans. It has one upright Regular cut; do not
synthesize bold or italic. Keep it out of controls and dense data, and use it
at 18 px or larger outside the wordmark.

On phones, normal reading copy stays 15 to 16 px. Eleven to 13 px is reserved
for brief captions, metadata, freshness, and attribution. Times and counts use
tabular numerals. No new monospace or display family is introduced.

The handoff includes installable desktop fonts and matching browser files:

| File | Purpose |
| --- | --- |
| `fonts/LibreCaslonDisplay-Regular.ttf` | Installable Caslon Regular 400 |
| `fonts/PublicSans-Variable.ttf` | Installable Public Sans upright, weights 100-900 |
| `fonts/PublicSans-VariableItalic.ttf` | Installable Public Sans italic, weights 100-900 |
| `fonts/libre-caslon-display-400.woff2` | Caslon browser file |
| `fonts/public-sans-variable.woff2` | Public Sans upright browser file |
| `fonts/public-sans-variable-italic.woff2` | Public Sans italic browser file |

Install both Public Sans TTF files in desktop design applications so upright
and italic resolve as one family. If a design application cannot use variable
fonts, install the 400, 500, 600, and 700 upright and italic cuts from
`fonts/static/` instead. Install the variable pair or the static set, not both,
because duplicate installs can split or duplicate the family menu. Upstream
source details ship beside the fonts in
[`public/brand/fonts/README.md`](../../public/brand/fonts/README.md). The
license copies are in [`public/brand/licenses`](../../public/brand/licenses)
and must travel with any font handoff.

### Product type scale

| Role | Size and line height | Typeface and normal weight |
| --- | --- | --- |
| Caption | 11 px / 1.4 | System sans 400-600 |
| Prominent metadata | 13 px / 1.5 | System sans 400-600 |
| Compact body | 15 px / 1.55 | System sans 400 |
| Reading body | 16 px / 1.6 | System sans 400 |
| Section label | 13 px / 1.25, uppercase, open letter spacing | System sans 600 |
| Row meta line | 14 px / 1.45 | System sans 400 |
| Row title | 17 px / 1.35 | System sans 600 |
| Section title | 20 px / 1.15 | System sans 600-700 |
| Product page title | 28 to 40 px on phones, up to 48 px on wide screens / tight, about 1.05 | System sans 700-800 |

Settings still uses the shared `.display-1` class, which is weight 600 and
scales to about 58 px on a wide screen. It is outside this range and is due to
be brought into it.

Use weight 500 for compact controls and 600 for row titles or primary labels.
Reserve 700 and heavier for page and section titles, numerics, or rare
emphasis, never for normal prose. On touch
devices, inputs, textareas, and selects stay at 16 px so iOS does not zoom the
page when a field receives focus.

Mapbox supplies the cartographic type used for labels drawn inside the map
canvas. Treat that as a functional map exception, not a third Radius typeface.
Map controls, popups, sheets, and lists remain System sans.

## Product design

The product should make a useful local decision clear quickly, with recognizable county photography and source-qualified information.

### Hierarchy

- Lead with the current condition, the strongest answer, or the next useful action.
- Keep one clear primary action in a section. Secondary actions should be quieter.
- Reveal supporting detail after the first decision is understandable.
- Remove boxes, labels, and buttons that do not help someone decide or act.
- Use headings to name content, not to add a slogan above it.

### The product proof sequence

The interface earns the brand promise in this order:

1. **State the scope.** Use the user's precise location when they gave it,
   then their chosen town or the county. Do not quietly substitute a rough
   network location for a named place.
2. **Lead with the useful current fact.** The place, condition, event, or
   service comes before a catalog count, decorative label, or pitch.
3. **Show why it is trustworthy.** Put the source, checked time, and any
   material uncertainty beside a live claim, not behind a generic trust page.
4. **Offer one honest next move.** Give a clear action such as directions,
   a phone number, a reservation link, or a way to widen the search. Do not
   imply that Radius completed an action it cannot complete.

If a surface cannot satisfy this sequence, simplify it until it can. The
product should feel like someone who knows the county and is careful with
facts, not a feed trying to fill space.

### Surfaces

- White is the default page ground. Ordinary content sits on it as rows. Surface is for sheets, menus, and other layers that sit above the page.
- Use thin rules and space to separate content. A shadow belongs only to a layer that is actually above the page, such as a sheet or menu.
- Corners follow the radius scale in Interface shape below. A corner never makes ordinary content into a card.
- The app opens in light appearance by default, independently of the OS. The shared header appearance control saves an explicit light or dark choice on the device. Dark appearance uses the separate Dark canvas and Dark surface tokens, not an inversion of the light palette. Every route honors the same chosen appearance.
- Beer keeps the same White, Charcoal, Deep Coral, and clean surface foundation as the rest of the app. Real beer colors and taproom photography may carry the subject; Ochre Amber is limited to active taste choices, flagship markers, and beer-specific metadata.
- Oversized Ripple arcs may run off an edge on a hero, onboarding screen, empty state, or social image. Do not place them behind every section.
- The normal product shell is clean White, rules, typography, real local
  material, and useful data. A Ripple bloom is an opt-in editorial moment,
  never a default page background. Use one visual idea at a time.

### Interface shape (owner-approved November 10, 2026)

The owner approved the "Plain tool, with the coral plate" direction on November 10, 2026. It changes the interface shape only. The palette, typefaces, and brand version stay as they are. These rules apply to Today, Map, Events, Saved, Find, Tools, Settings, Ask, place pages, event pages, and town pages. Specialty guide pages still carry older treatments until their own pass; do not copy those treatments into the pages listed here.

The November 19 Today layout puts the local date and daypart above a full-width
phone photograph. The coral caption carries the town above the place name and
grows with the name. An independent bookmark sits beside it. Local guides follow
with photographs above their titles. Keep the date and forecast readable before
the photograph, with the high, low, sunrise and sunset directly visible.


- **Rows, not cards.** Ordinary content sits on the page ground as rows separated by a 1 px hairline (`--app-border`) or by space. Do not put a bordered, filled, or shadowed card around ordinary content, and do not add gradients or glows. A bordered surface is still right for form fields, menus, sheets, and floating layers over the map.
- **Radius scale.** `--app-radius-sm` is 4 px, for small markers, focus outlines inside rows, and the coral time block. `--app-radius-md` is 6 px, for fields, buttons, menus, and row thumbnails. `--app-radius-lg` is 8 px, for sheets, drawers, and floating panels over the map. `--app-radius-xl` is 10 px, for a rare larger feature surface.
- **Capsules.** A full capsule appears only on compact filter chips, status badges, and toggle switches. Buttons, navigation, rows, and informational tags are never capsules. An informational tag is plain text. A selected filter chip is filled ink (`--app-ink` with `--app-bg` text), never coral.
- **Type carries the hierarchy.** Page titles are heavy System sans. Row titles are 17 px at weight 600. Meta lines are 14 px in muted ink. Section labels are 13 px uppercase with open letter spacing. Libre Caslon Display is reserved for the wordmark, the photographic cover story on Today, and selected guide headlines.
- **Flat chrome.** Top bar icons are unboxed ink glyphs. The bottom bar is flat and attached to the screen edge, and a 2 px Deep Coral rule marks the active tab.
- **One bold moment per page.** A page may hold one solid Deep Coral block. Only Today and Events have one: on Today it is the coral name plate over the lead photograph, and on Events it is the lead event's time block. Do not add one to any other page. No other Deep Coral field appears on the page except the single filled coral action the view already has, such as Directions on a place page. The name plate is a solid block that overlaps the photograph's edge; it is not a color wash over the image.
- **Events opens with Tonight and This weekend.** Give the evening one lead and the weekend up to two distinct picks. Keep the event name, Frederick-local time and attendance location beside the picture. Identify venue photos as venue photos and retain their required credits. A listing with no reviewed image can lead on its time and title.
- **Events and map share one selection.** On phones, put the selected photograph and event information below the map. At 720 pixels and wider, place the agenda beside the map. The number on a marker matches the event in the agenda. Keep separate times at a shared venue reachable, preserve image credits and keep listings without a confirmed map location in the agenda.
- **Media in rows.** A row shows a photo thumbnail only when a real photograph exists. A row without one keeps the same media slot width, so titles stay aligned down the list, and shows its category glyph in muted ink (`--app-ink-3`) at about 24 px, level with the first line of the title. That glyph has no background, border, tint, or rounded tile.
- **Answer first on detail pages.** A place page, place sheet, or event page puts one status line under the title that carries the answer and its caveat together: the hours when they are current, otherwise "Hours not recently confirmed" with the date the hours themselves were last checked on its own line under it. The live claim keeps its own source and freshness beside it, as the proof sequence asks: that date in the status line, and the hours provenance with the hours table. Record provenance (the source tier, the Google match, the listing check, the record's own update when it falls on a different day, and on events the listing kind, publisher, check date, and official page) sits in one muted source line after the content. Every date says what it dates. Two dates for one fact never sit side by side, and they never disagree. Attribution tied to a single fact stays with that fact: the description credit, each field note's own date and link, and the menu source. Do not tell visitors of a public place to "check with the business".
- **Text link colors.** Coral text uses `--app-link` or `--app-brand-text`. Creek text uses `--app-cool-text`, and Catoctin Forest text uses `--app-forest-text`. Never use `--app-brand-press`, `--app-brand`, or `--app-cool` directly as a text color, because they fail contrast in dark appearance. These three are fill colors, and a fill token is never a text color. White text on a coral fill sits on `--app-brand-press` and uses `--app-on-brand`.

A rounded, bordered card around ordinary content is a regression from this direction.

### Interaction

- Touch targets are at least 44 by 44 px.
- A control must look interactive before hover. Mobile has no hover state.
- Use one disclosure system for rows. A chevron means more detail; it should not appear on inert content.
- Keep primary navigation stable across pages.
- Preserve a user's position when opening and closing sheets or map details.

### Motion

Motion should explain state or place, not advertise the interface.

- Fast response: 160 ms.
- Normal transition: 240 ms.
- Larger reveal: up to 420 ms.
- Use gentle ease-out motion. Avoid bouncing cards, looping blobs, or decorative parallax.
- The Ripple may expand once during launch or a meaningful live-state change.
- Respect reduced-motion preferences and preserve all information without animation.

### Release gate

Before a new or materially changed public surface ships, review it at a 375px
phone width and a wide desktop width. Check that the primary task is visible
without reading a long introduction, the active scope is clear, every visible
control works on touch, and live statements show their source or freshness.
Review Today, Ask Radius, Beer, Live conditions, All tools, and the map as a
set whenever a shared visual token, navigation rule, or data-display pattern
changes. The app should remain one field guide, not a collection of separately
designed screens.

## Photography

Real Frederick photography is one of the strongest advantages of the product. Use owned work before stock or generated imagery.

- Show recognizable streets, businesses, towns, landscapes, and people using Frederick County.
- Keep color natural. A small warm adjustment is fine; heavy presets are not.
- Do not put a Deep Coral, Plum, or warm color wash over a photograph. When text
  needs contrast, give it a separate neutral Charcoal panel or a local neutral
  gradient that does not recolor the image.
- Avoid generic hands-with-coffee, empty storefront glamour shots, and images that could represent any town.
- Favor a clear subject and enough negative space for interface text when a photo is used as a hero.
- Use aerial photography when it adds geographic understanding. Do not use it as filler.
- Preserve rights, date, location, and attribution in the private Lightroom or asset manifest. Remove unnecessary public EXIF and precise GPS coordinates from web derivatives.

Recommended master crops are 3:2 for photography, 4:3 for in-product lead images, 1:1 for social posts, 1.91:1 for link previews, and 9:16 for stories. Choose the crop around the subject instead of forcing one master crop into every channel.

## System in use

The current product must be checked separately before a release. The historical reference
captures in [`public/brand/examples`](../../public/brand/examples) use a 390 px
mobile viewport and were made on July 22, 2026. They contain no development
indicator, private account data, or degraded local API state. Time-sensitive
facts shown in a capture document that interface state; they are not evergreen
claims for future campaign use. These July captures retain the earlier warm palette and Public Sans runtime; they are not version 1.4 screenshots.

Every product task should make three behaviors clear:

1. **Start from a chosen scope.** Name the town, county, or user-selected
   location before ranking nearby results.
2. **Show source and freshness.** Keep the source and update time beside the
   live claim they support.
3. **Lead to the next useful action.** Make one next step clear and keep
   secondary detail behind an honest disclosure.

### Shared interface hierarchy

- White is the normal ground, and ordinary content sits on it as ruled rows.
  Surface holds a sheet, menu, or form field only when the boundary helps
  someone understand the task.
- System sans carries product page titles, section and row titles, labels,
  body copy, source, freshness, time, place, distance, controls, and data.
  Libre Caslon Display is reserved for the header wordmark, the photographic
  cover story headline on Today, and selected specialty guide headlines.
- Deep Coral identifies the Radius shell, the one bold block on a page, and the
  single filled primary action. A chevron only appears when a row opens more
  information.
- The top bar and primary navigation remain stable. Specialty pages change the
  subject and may use a functional data color, but they do not invent a new
  shell, type hierarchy, or row language.

### Historical reference surfaces (July 22, 2026)

| Surface | What the historical UI demonstrates | Reference capture |
| --- | --- | --- |
| Today | The next useful item leads; time, place, status, action, and disclosure remain in one reading order. | [`ui-today-mobile.webp`](../../public/brand/examples/ui-today-mobile.webp) |
| Ask Radius | Area scope appears before the question; example prompts stay quiet; Brick identifies the primary submit action. | [`ui-ask-radius-mobile.webp`](../../public/brand/examples/ui-ask-radius-mobile.webp) |
| County map | The base map stays warm and quiet; streets, water, controls, and attribution remain legible. | [`ui-map-mobile.webp`](../../public/brand/examples/ui-map-mobile.webp) |
| Live conditions | Urgency, update time, source, and next action appear together. Creek can structure live-system data while Brick marks an alert. | [`ui-pulse-mobile.webp`](../../public/brand/examples/ui-pulse-mobile.webp) |
| All tools | A large practical-tool directory still uses the same page hierarchy, rows, disclosure, Cream ground, and stable navigation. | [`ui-compass-mobile.webp`](../../public/brand/examples/ui-compass-mobile.webp) |
| Beer | Ochre describes beer color, taste choices, flagship status, or metadata. It does not replace the normal Radius shell. | [`ui-beer-mobile.webp`](../../public/brand/examples/ui-beer-mobile.webp) |

Search and Ask Radius have different jobs. Search retrieves a known place,
event, town, or tool. Ask Radius gives a sourced answer or builds a plan around
constraints. Keep that boundary clear in labels, descriptions, and handoffs.

## Maps and data

The map is part of the identity because Radius is about place.

- Keep the base map quiet so markers and live layers remain legible. A shell palette update does not silently replace the map style.
- Use category colors to organize data, but keep the product shell in the core palette.
- A selected marker must show a name and useful context. A bare pin is not an answer.
- In Events, a number with a plus sign counts nearby performances. A tap zooms in. Plain numbers match agenda rows. Keep neighboring touch targets separate at every zoom. At a shared address, let people cycle through individual showtimes.
- On Map, a numbered circle opens a list of places on that block. Keep the street visible when someone picks a place. Bring its photo into view inside the panel and keep the current zoom if the visitor already zoomed closer. At maximum zoom, list every place in the group.
- Use exact venue photographs in the agenda and map choices. Keep the venue caption and credit with the image. If artwork fails, only use the photograph of a confirmed single venue. Keep online and multi-site entries usable without it.
- Live layers need a timestamp and source. Stale or unavailable data must say so.
- Countywide views should include Frederick City without making downtown the automatic center of every answer.
- Never imply government endorsement. Official data should keep its source label and link.

## Voice

Frederick Radius should sound like a careful local editor.

- Write complete sentences in public copy.
- Use specific Frederick facts when they help someone decide.
- Say what the app knows, where the information came from, and when it may be stale.
- Keep third-party attribution attached to the fact it supports.
- Use short labels where a label is expected. Do not turn normal paragraphs into fragments.

Avoid generic slogans, repeated rhetorical patterns, groups of three used for rhythm, and filler such as `discover`, `curated`, `hidden gem`, or `vibrant` when a concrete detail would be more useful. Generated answers must not claim personal experience or certainty that the data does not support.

## Social and share assets

The source kit includes:

- A 1024 px avatar.
- A 1640 by 624 Deep Coral Facebook cover and a coordinated natural-photography cover, both composed for the shared safe area.
- A 1080 px square brand post.
- A 1080 by 1350 portrait brand post.
- Editable square event and open-now templates.
- A 1080 by 1350 owned-photography post template.
- A 1080 by 1920 owned-photography story template and brand frame.
- A 1200 by 630 Open Graph card.
- A 1080 by 1350 photo-led Facebook Page launch post and a 1080 by 1350 Facebook food-truck launch post.
- Four 1080 px square season cards for the Facebook season carousel.
- A 1200 by 630 food-truck page Open Graph card.
- Six 18 by 24 poster masters. The original set uses owned Frederick photography and the historical July 22, 2026 product captures. The two product posters (`posters/product-today.svg` and `posters/ask-radius.svg`) embed captures that retain the earlier warm palette and Public Sans runtime, so recapture the product before printing them as version 1.4 artwork. The campaign pair adds the live field-guide concept and a tracked production QR.
- Six CR80 NFC card masters. The general and partner pairs remain editable templates. The Radius Signal pair adds a finished public-facing card with separate tracked NFC and QR destinations.

NFC cards follow [`NFC_CARD_GUIDE.md`](NFC_CARD_GUIDE.md). Never ship a
decorative or untested QR code, and test both the tap target and printed
fallback before production.

Use the Deep Coral frame for brand messages. Use the White frame for events and
useful information. Use Catoctin Forest for an open-state label. Use an Amber
label when the subject is live, time-sensitive, sun-related, or specifically
about beer.

Keep Catoctin Forest as a small landscape or outdoor cue in campaign work. It
should not replace Deep Coral as the brand frame. Ochre Amber should describe a real
condition or a specific beer subject; it is not a decorative yellow accent.

Do not publish placeholder copy. Confirm names, dates, times, and source information before export.

## Platform and app delivery

The operating-system surfaces use the same Ripple geometry and palette as the
product. They are generated by `scripts/build-push-icons.ts`.

| Surface | Current asset or route | Rule |
| --- | --- | --- |
| Browser icon | `src/app/icon.png` | 32 px Deep Coral tile with the one-arc favicon Ripple |
| Multi-size favicon | `src/app/favicon.ico` | One-arc Ripple at 16, 32, and 48 px |
| PWA launcher | `public/icons/icon.svg`, `icon-192.png`, `icon-512.png` | Three-arc Ripple on a Deep Coral squircle with transparent corners |
| Maskable launcher | `public/icons/icon-maskable.svg`, `icon-maskable-512.png` | Full-bleed Deep Coral with the Ripple inside the mask-safe center |
| Apple touch icon | `src/app/apple-icon.png` | Opaque 180 px Deep Coral tile; iOS supplies the corner mask |
| Push notification icon | `public/icons/icon-192.png` | Same branded launcher icon used by the service worker |
| Android status badge | `public/icons/badge-72.png` | Monochrome one-arc silhouette; Android applies the color |
| Installed-app splash | `/apple-splash` and the PWA manifest | White ground with the Deep Coral tile and display wordmark |
| Link preview | `/api/og` | 1200 by 630 by default; `format=story` creates 1080 by 1920 |

The manifest name is `Frederick Radius`; the operating-system short name is
`Radius`. Light installed-app chrome and launch backgrounds use White. Dark browser chrome uses Dark canvas through the platform brand contract; do not substitute Charcoal text ink for the dark canvas.
The default site and beta share cards use a Deep Coral frame. Place, event,
municipality, category, collection, and daily cards use the lighter information
frame and may apply a semantic accent.

Launcher and notification URLs carry the version from
`src/lib/platform-brand.ts`. Bump `ICON_VERSION` whenever generated icon
artwork changes so installed apps and service workers do not retain the old
files. Stable share cards must avoid open-now or clock-dependent claims. A
time-specific card needs the date in its URL, as the daily almanac does, so a
social cache cannot reuse yesterday's image.

## Governance

The canonical values, revision, and Ripple geometry live in
[`src/lib/brand.ts`](../../src/lib/brand.ts). Platform names, descriptions,
theme color, versioned icon URLs, and operating-system asset roles live in
[`src/lib/platform-brand.ts`](../../src/lib/platform-brand.ts). The product
token mirror lives in [`src/app/globals.css`](../../src/app/globals.css).

Run the following after changing the identity:

```sh
npm run build:brand
npm run build:push-icons
npm run build:brand-guide
npm run typecheck
npm run style:lint
npm test
```

`npm run build:brand` rebuilds the editable SVGs, PNG exports, font package, licenses, and asset manifest. Do not redraw the Ripple in a component or design file when the source asset already exists.

The generated kit contains 43 SVG masters: seven marks, six lockups, eighteen
social assets, six posters (four in `posters/` and the campaign pair in
`campaign/`), and six NFC card masters. Forty-one write a PNG export beside
the SVG. The two photography posters (`posters/you-are-here.svg` and
`posters/whole-county.svg`) write their PNGs to the ignored
`output/brand/posters/` folder instead, and the campaign pair under
`public/brand/campaign/` is generated locally and is not committed. The kit's
manifest also records 14 font files plus the separately generated launcher,
favicon, Apple, notification, splash, and dynamic Open Graph surfaces.

A successful local build does not mean the brand is live. Commit and push the
generated files, wait for the production deployment, then check the public
manifest, icon URLs, default share card, and a new uncached page. Record the
deployed commit when announcing that a brand revision is live.

Before release, check the product header at 320 px, the app icon, installed-app splash, offline page, default share card, and at least one event or place share card.
