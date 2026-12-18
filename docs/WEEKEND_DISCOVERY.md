# Planning and sharing a Frederick weekend

Search and Find carry an Eastern Friday date into the Events list and its linked map. A date such as `lens=weekend-2026-12-25` identifies that specific Friday evening through Sunday. A saved URL keeps its original weekend. Expired events still drop out.

## Event and outing cards

The existing `/api/og` renderer uses the public event identity, a confirmed date or time, and its attendance label. A plan link and the **Download outing card** control use the same ordered public stops. The image request excludes plan tokens, coordinates, preferences, personal times, notes and unscheduled choices. The link to reconstruct a plan remains a separate user action. Only one event lookup may be made per image. Missing or ineligible records receive generic artwork.

A photo must be an owned primary image of that exact place. Gallery-only shots, unconfirmed appearances, publisher art, licensed venue media and provider photos remain outside the sharing feature. Seasonal archive images are restricted to the appropriate season. A failed image read leaves the type layout intact. The normal link image is 1200 by 630 and the story is 1080 by 1920.

## Loading existing venue photos

Run `npm run build:venue-previews` after reviewing a new local photo or replacing a file. Commit the reviewed preview table with the photo change. `npm run build:venue-previews -- --check` checks a local reproduction. The generator uses Sharp and ThumbHash offline. The browser receives small precomputed WebP data URLs keyed by the exact file path. A preview never supplies an independent image, caption, right or venue match. Existing attribution, visibility rules and failure handling still belong to the component.

## Auditing unused code

Run `npm run audit:unused` and `npm run audit:unused:production`. Both print review candidates and never remove code. Review both reports because tools, stories, dynamic imports, native scripts and scheduled jobs may be invisible in production mode. The two font packages supply files to `scripts/build-brand-assets.ts`. Tailwind is imported by CSS. A browser fixture is injected by path. Keep those explicit exceptions when reviewing results. Confirm suspected unused code with reference searches and route, script and workflow ownership before removal. Measure a production download before attributing a speed gain to cleanup.
