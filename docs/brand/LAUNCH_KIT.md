# Frederick Radius launch kit

Frederick Radius Brand System 2.0 - November 29, 2026

This kit is for the public beta. The public name is Frederick Radius. Its
tagline is `Frederick County starts where you are.` Its plain-language
description is `Current local information for Frederick County, organized
around where you are.` Keep the writing specific. Do not describe Radius as an
official service, and do not imply that a source or municipality endorses it.

The color keys `brick`, `cream`, and `ink`, and existing `*-brick` / `*-cream` asset filenames remain compatible aliases for Deep Coral, White, and Charcoal. They do not retain the former palette. Regenerate and review assets before using version 1.4 artwork; changing this guide alone does not update or publish exports.

## Ready-to-use visual assets

- `public/brand/posters/you-are-here.svg` and
  `output/brand/posters/you-are-here.png`: a practical poster for a
  shop window, event table, or social crop.
- `public/brand/posters/whole-county.svg` and
  `output/brand/posters/whole-county.png`: the countywide launch
  message.
- `public/brand/posters/product-today.svg` and `.png`: a product poster built
  around a captured Today interface. Recapture it before presenting the current product.
- `public/brand/posters/ask-radius.svg` and `.png`: an Ask Radius poster with a
  tested-QR placeholder and readable URL fallback.
- `public/brand/social/facebook-cover.svg` and `facebook-cover-photo.svg`:
  coordinated Deep Coral and owned summer-photography Facebook covers.
- `public/brand/social/avatar.svg`: the circle-safe account avatar.
- `public/brand/social/facebook-page-launch-photo.svg`: the photo-led public
  beta launch post using the same owned summer Frederick photograph.
- `public/brand/social/facebook-season-{summer,fall,winter,spring}.svg`: four
  square, consistently branded photographs for a seasonal carousel.
- `public/brand/social/facebook-group-launch.svg`: the Frederick food-truck
  campaign image, built from owned photography with the tracked `food-truck`
  beta access code.
- `public/brand/social/og-food-trucks.svg` and `.png`: the 1200 by 630
  food-truck page share card, with the campaign headline, confirmed weekly
  stops, 20 local vendors, and owned Frederick night photography.
- `public/brand/social/feed-event-template.svg`: a square event post.
- `public/brand/social/feed-live-template.svg`: an open-now or live update.
- `public/brand/social/photo-post-template.svg`: an editable 4:5 photo post.
- `public/brand/social/photo-story-template.svg`: an editable 9:16 story.
- `public/brand/nfc/general-front.svg` and `general-back.svg`: general CR80 NFC
  card masters.
- `public/brand/nfc/partner-front.svg` and `partner-back.svg`: blank partner or
  venue CR80 NFC card masters.

The embedded product screenshots are historical July 22, 2026 captures, not version 1.4 product proof. Rebuilding a frame does not refresh their pixels.

The SVG is the editable master. Use the PNG for posting or a print proof.
`npm run build:brand` writes the two photography poster PNGs to the ignored
`output/brand/posters/` folder for local handoff. They are not public app assets.
Other listed exports keep their existing public locations. The
poster photographs and UI captures are embedded in the SVG, so the files do
not depend on a Dropbox link. Do not add a QR code until its final URL has been
tested from a printed proof on both iPhone and Android. Keep the plain URL
beside it. Follow `docs/brand/NFC_CARD_GUIDE.md` for NFC trim, safe area,
programming, and proofing.

## Brand consistency before export

- Product UI uses System sans from the device. Use Public Sans for exported
  campaign titles, captions, details, dates,
  and calls to action. The package includes variable upright and real italic
  files. Use Libre Caslon Display Regular only for the wordmark or a rare large
  editorial or campaign headline; never synthesize a bold or italic Caslon.
- Keep Deep Coral, White, Charcoal, the Ripple, and owned Frederick photography as the
  recognition system. Catoctin Forest is a restrained outdoor or landscape
  data cue, not an alternate campaign theme.
- Use Catoctin Forest for an open-state label. Use Ochre Amber only when the
  post describes something live, cautionary, related to sunlight, or
  specifically about beer. In beer material, it can
  mark an active taste choice, a flagship beer, or beer and brewery metadata.
  Do not use it as a general yellow decoration or a full campaign theme.
- Use one solid Ripple at the correct optical size. Opacity is only for
  background texture or motion. Do not add a location pin,
  initials, or another logo treatment.
- Check the final crop at the actual phone size. A layout that works on the
  editable master can still fail when a platform trims its edges.
- Add useful alt text that names the photographed place and describes what is
  visible. Do not repeat the caption word for word.

## Social post drafts

### Public beta

I have been building Frederick Radius for over a year because useful local
information is scattered across too many places. Radius puts nearby places
beside today's events, then adds county information that is usually harder to
find. It is still in beta, so I am fixing real problems as people find them.

Try it: [URL]
Access code: food-truck

### Today page

If the air is bad, Radius should not tell you it is a great time to get
outside. That sounds obvious, but local feeds do not always agree or arrive at
the same time. The Today page now puts safety information ahead of suggestions.

[URL]

### Ask Radius

Try asking Radius for a breakfast sandwich near you. The answer should start
nearby, explain why a place fits, and give you a useful next step. If it gives
you a bad answer, send me the exact question. That is useful beta feedback.

[URL]

### Countywide

Frederick County does not stop at downtown. Radius covers the city and the
surrounding towns with the same nearby search and event tools.

[URL]

### How it is made

Radius uses live public data, but some of its most useful details came from
walking downtown with the mapping tool I built. Benches and trash cans were not
available in one reliable dataset, so I recorded them myself. I have rebuilt
parts of Radius more times than I can count because I want the tool to work
here.

[URL]

### Photography

I took this photo in [PLACE] on [DATE]. Frederick Radius gives me a way to put
my photography and the local information together without turning the county
into another generic directory.

[URL]

## Short press pitch

**Subject:** Frederick maker opens countywide local information app for public beta

I am a Frederick-based photographer and small-business owner, and I have spent
more than a year building Frederick Radius. The mobile guide covers Frederick
City and the surrounding county. It brings current local sources into one
location-based view, including details I have mapped by hand.

The app is in public beta because local data is messy and the useful details
need real testing. I can share screenshots, the story behind the project, and
examples of the information I have mapped by hand. The beta is at [URL], using
access code [CODE].

## Press fact sheet

- Name: Frederick Radius
- Website: `frederickradius.app`
- Status: Public beta
- Maker: Mike D. / MAD Productions
- Based in: Downtown Frederick, Maryland
- Scope: Frederick City and Frederick County municipalities, plus Urbana
- Positioning: An independent Frederick County local information app
- Revenue model: [Describe honestly before outreach]
- Contact: `hello@frederickradius.app`
- Government status: Independent and not affiliated with or endorsed by any
  city, county, state, or federal agency
- Photography: Original Frederick photography owned by the maker unless a
  source credit states otherwise

## Before anything is printed or pitched

- Confirm the beta URL and access code in a private browser window.
- Test every QR code from a physical proof. Keep the readable URL beside it.
- Verify the Privacy and Terms pages, including the email-use explanation.
- Keep the independent-project disclaimer visible in the footer and fact sheet.
- Remove EXIF and precise GPS metadata from public photo derivatives.
- Check every featured business name, town, open status, and link on the day of
  publication.
- Keep third-party data attribution attached to the information it supports.
- Confirm that safety language never replaces 911 or an official source.
- Prepare one phone screenshot each for Today, Map, Events, and Ask Radius.
- Set a real person and monitored inbox for press and correction requests.
- Make sure error monitoring, uptime alerts, and the correction form work.
- Save the final copy, image source, rights note, and publish date for every
  campaign asset.
- Export from the current SVG master and compare it with the live app header,
  avatar, and share card before publishing a campaign set.
- Rebuild the app icons after any Ripple or core-color change, then bump the
  icon version in `src/lib/platform-brand.ts` so browsers, installed apps, and
  the service worker request the new files.
- Treat a rebuilt SVG, PNG, icon, or PDF as local until its commit is deployed
  and the public URL has been checked. A successful export is not evidence that
  production has changed.

## Public-response rule

Answer with the actual fix, source, or limitation. Do not argue about AI. Do
not treat every comment as a product requirement, but investigate specific
claims that can be tested. If something is still wrong, say so plainly and put
it on the beta list.
