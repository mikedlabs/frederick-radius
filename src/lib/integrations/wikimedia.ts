import { RODDY_ROAD_ARCHIVE_PHOTO as roddy } from "@/data/roddy-road-archive-photo";
import { CREDITED_LOCAL_PLACE_PHOTOS, creditedPhotoCapturedOn, creditedPhotoOriginalSource } from "@/data/credited-local-place-photos";

/**
 * Wikimedia Commons photos for curated places.
 *
 * Photos must be verified-real on Wikimedia Commons. Each entry's URL
 * SHOULD return HTTP 200 from:
 *   https://commons.wikimedia.org/wiki/Special:FilePath/{file}?width={N}
 *
 * Mark each entry with a `verified` flag. Do not add unverified entries —
 * 404s create broken-image UX. Use `getLandmarkPhoto(slug)` to lookup;
 * unknown slugs return null and the PlaceCard falls back to a gradient
 * + category glyph automatically.
 *
 * If you want to add an image: search https://commons.wikimedia.org for
 * the location, copy the exact File:... name, verify the Special:FilePath
 * URL returns 200, then add an entry below with verified:true.
 */

export type WikimediaPhoto = {
  file: string;
  alt: string;
  author: string;
  license: string;
  source_url: string;
  verified: boolean;
  /** Actual capture date from reviewed source metadata, never its review date. */
  capturedOn?: string;
  /** Existing reviewed local copy; retain the Commons source and attribution. */
  localSrc?: string;
  licenseUrl?: string;
  /** An earlier publication the reviewed source file was copied from. */
  originalSourceUrl?: string;
  /** Internal change record; never printed on a public surface. */
  modifications?: string;
  /** The stored bytes differ from the source file (resized, converted,
   *  recompressed, cropped or metadata removed). CSS display cropping and
   *  Commons-served renditions do not count; unclear records count as edited. */
  edited: boolean;
  /** Retain the reviewed subject when a card or hero crops the photograph. */
  objectPosition?: "center" | "left" | "right" | "top" | "bottom" | `${number}% ${number}%`;
  /** Prefer reviewed bundled bytes without claiming the provider image is wrong. */
  preferLocal?: boolean;
  /** When true, this curated photo WINS over the place's Google photo in
   *  PlaceHero — for landmarks whose Google hero is wrong or weak (verified by
   *  eye, per-place). Default/omitted: the Google photo wins and this only
   *  fills the gap when there is none. */
  preferCurated?: boolean;
};

// Curated Creative-Commons / public-domain establishing photos for marquee
// county landmarks that have NO Google photo (so the detail hero would
// otherwise fall back to the designed gradient plate). A real Google photo of
// the business still wins over these in PlaceHero — they only fill the gap.
// Initial entries were checked against Commons metadata and their
// Special:FilePath URL confirmed HTTP 200 image/jpeg (2026-06-20).
// Later additions record their verification date where added.
export const LANDMARK_PHOTOS: Record<string, WikimediaPhoto> = {
  ...Object.fromEntries(Object.entries(CREDITED_LOCAL_PLACE_PHOTOS).map(([slug, record]) => {
    const { file, image } = record;
    const capturedOn = creditedPhotoCapturedOn(record);
    const originalSourceUrl = creditedPhotoOriginalSource(record);
    return [slug, {
      file, alt: image.alt, author: image.creator, license: image.license.label,
      source_url: image.source_url, verified: true, localSrc: image.src,
      licenseUrl: image.license.url, modifications: image.modifications, edited: image.edited,
      ...(capturedOn === undefined ? {} : { capturedOn }),
      ...(originalSourceUrl === undefined ? {} : { originalSourceUrl }),
      ...("preferLocal" in record ? { preferLocal: record.preferLocal } : {}),
      ...("objectPosition" in record ? { objectPosition: record.objectPosition } : {}),
    } satisfies WikimediaPhoto];
  })),
  "carroll-creek-linear-park-frederick": {
    file: "Carroll Creek Park Frederick MD1.jpg",
    alt: "Carroll Creek Linear Park in downtown Frederick, showing the landscaped creek promenade and footbridges.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    source_url: "https://commons.wikimedia.org/wiki/File:Carroll_Creek_Park_Frederick_MD1.jpg",
    // Served as Commons renditions; no stored copy was changed.
    edited: false,
    verified: true,
  },
  "cunningham-falls-state-park-thurmont": {
    file: "Cunningham Falls.jpg",
    alt: "Cunningham Falls partially frozen in February 2005 at Cunningham Falls State Park near Thurmont.",
    author: "Alyson Hurt",
    license: "CC BY 2.0",
    source_url: "https://commons.wikimedia.org/wiki/File:Cunningham_Falls.jpg",
    localSrc: "/place-photos/cunningham-falls.jpg",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    modifications: "Historical photograph from February 2005. Display may resize or crop.",
    // The reviewed record gives the month only.
    capturedOn: "2005-02",
    // The record does not say whether the local bytes match the source file.
    edited: true,
    preferLocal: true,
    verified: true,
  },
  "historic-roddy-road-covered-bridge-thurmont": {
    file: roddy.file, alt: roddy.image.alt, author: roddy.image.creator,
    source_url: roddy.image.source_url, localSrc: roddy.image.src,
    license: roddy.image.license.label, licenseUrl: roddy.image.license.url,
    objectPosition: roddy.objectPosition, modifications: roddy.image.modifications,
    edited: roddy.image.edited, verified: true,
  },

  // Added 2026-10-13 UTC: Commons subject/author/license metadata checked,
  // Special:FilePath width=1200 confirmed 200 image/jpeg, and thumbnails
  // reviewed by eye. These fill gaps without overriding eligible Google photos.
  "baker-park-frederick": {
    file: "Baker Park Swinging Bridge Frederick MD2.jpg",
    alt: "The swinging bridge and park grounds in Baker Park, Frederick.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    source_url: "https://commons.wikimedia.org/wiki/File:Baker_Park_Swinging_Bridge_Frederick_MD2.jpg",
    edited: false,
    verified: true,
  },

  // preferCurated — these places HAVE a Google hero, but it's wrong or weak
  // (checked by eye 2026-06-20), so the curated landmark shot wins instead.
  "barbara-fritchie-house-frederick": {
    file: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].file,
    alt: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.alt,
    author: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.creator,
    license: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.license.label,
    source_url: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.source_url,
    localSrc: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.src,
    licenseUrl: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.license.url,
    modifications: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.modifications,
    edited: CREDITED_LOCAL_PLACE_PHOTOS["barbara-fritchie-house-frederick"].image.edited,
    verified: true,
    // Google hero is dominated by a directional park sign, not the house.
    preferCurated: true,
  },
  "catoctin-furnace-thurmont": {
    file: "Catoctin Iron Furnace copy.jpg",
    alt: "The stone Catoctin Iron Furnace ruins and casting shed near Thurmont, photographed in 2017.",
    author: "G Wayne Rhodes",
    license: "CC BY-SA 4.0",
    source_url: "https://commons.wikimedia.org/wiki/File:Catoctin_Iron_Furnace_copy.jpg",
    localSrc: "/place-photos/catoctin-furnace.jpg",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    modifications: "Resized to 1,200 px and recompressed as JPEG; display may crop the photograph.",
    edited: true,
    verified: true,
    // Google hero is a waterfall, not the iron furnace (misattributed).
    preferCurated: true,
  },

  // Added 2026-11-30: exact Frederick County places matched to Wikimedia Commons
  // via Wikidata P18 and Commons categories, verified against Commons imageinfo
  // extmetadata for CC / Public Domain license and author attribution. Served
  // directly via Commons Special:FilePath (edited: false).
  "monocacy-national-battlefield-frederick": {
    file: "Best Farm small house MD1.jpg",
    alt: "Historic Best Farm house at Monocacy National Battlefield in Frederick.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Best_Farm_small_house_MD1.jpg",
    edited: false,
    verified: true,
  },
  "gathland-state-park-burkittsville": {
    file: "Gathland War Correspondents Memorial 2016.JPG",
    alt: "War Correspondents Memorial Arch at Gathland State Park near Burkittsville.",
    author: "Antony-22",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Gathland_War_Correspondents_Memorial_2016.JPG",
    capturedOn: "2016-04-16",
    edited: false,
    verified: true,
  },
  "mount-olivet-cemetery": {
    file: "MountOlivet.jpg",
    alt: "Mount Olivet Cemetery grounds in Frederick.",
    author: "D C McJonathan",
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:MountOlivet.jpg",
    edited: false,
    verified: true,
  },
  "maryland-school-for-the-deaf": {
    file: "Maryland School for the Deaf, a view of Ely Building for both Middle School and High School, Oct 19 2012.jpeg",
    alt: "Ely Building on the Maryland School for the Deaf campus in Frederick.",
    author: "Deaf Anonymous",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Maryland_School_for_the_Deaf,_a_view_of_Ely_Building_for_both_Middle_School_and_High_School,_Oct_19_2012.jpeg",
    capturedOn: "2012-10-19",
    edited: false,
    verified: true,
  },
  "st-johns-cemetery-frederick-maryland": {
    file: "St Johns Cemetery 3rd Street Entrance 2012.jpg",
    alt: "Third Street entrance to Saint John's Cemetery in Frederick",
    author: "Pollockdog",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:St_Johns_Cemetery_3rd_Street_Entrance_2012.jpg",
    capturedOn: "2012-05-25",
    edited: false,
    verified: true,
  },
  "all-saints-episcopal-church-frederick-md": {
    file: "All saints and ucc spires Frederick.jpg",
    alt: "All Saints Episcopal Church spire in downtown Frederick.",
    author: "Jweaver28",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:All_saints_and_ucc_spires_Frederick.jpg",
    capturedOn: "2014-06-14",
    edited: false,
    verified: true,
  },
  "beth-sholom-congregation": {
    file: "BethSholomSanctuary.jpg",
    alt: "Beth Sholom Congregation sanctuary in Frederick.",
    author: "Xyz7890",
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:BethSholomSanctuary.jpg",
    edited: false,
    verified: true,
  },
  "frederick-armory": {
    file: "Frederick Armory.jpg",
    alt: "The historic Frederick Armory building in Frederick.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Frederick_Armory.jpg",
    capturedOn: "2008-11-28",
    edited: false,
    verified: true,
  },
  "burkittsville-historic-district-burkittsville": {
    file: "Burkittsville center of town MD1.jpg",
    alt: "Main Street in the Burkittsville Historic District.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Burkittsville_center_of_town_MD1.jpg",
    edited: false,
    verified: true,
  },
  "monocacy-national-battlefield-visitor-center-frederick": {
    file: "Memorial Day Flags - Monocacy National Battlefield - Frederick, Maryland.jpg",
    alt: "Monocacy National Battlefield Visitor Center grounds in Frederick.",
    author: "National Park Service",
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Memorial_Day_Flags_-_Monocacy_National_Battlefield_-_Frederick,_Maryland.jpg",
    capturedOn: "2016-11-18",
    edited: false,
    verified: true,
  },
  "the-national-shrine-of-saint-elizabeth-ann-seton-emmitsburg": {
    file: "Seton shrine basilica Emmitsburg MD1.jpg",
    alt: "Basilica of the National Shrine of Saint Elizabeth Ann Seton in Emmitsburg.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Seton_shrine_basilica_Emmitsburg_MD1.jpg",
    capturedOn: "2014-06-07",
    edited: false,
    verified: true,
  },
  "walkersville-high-school-walkersville": {
    file: "Walkersville High School Building.jpg",
    alt: "Walkersville High School exterior in Walkersville.",
    author: "Wallstreethotrod",
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Walkersville_High_School_Building.jpg",
    capturedOn: "2008-03-21",
    edited: false,
    verified: true,
  },
  "chimney-rock-thurmont": {
    file: "Journey Through Hallowed Ground Byway - Chimney Rock, Catoctin Mountain Park - NARA - 7719758.jpg",
    alt: "Chimney Rock overlook in Catoctin Mountain Park near Thurmont.",
    author: "National Archives and Records Administration",
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Journey_Through_Hallowed_Ground_Byway_-_Chimney_Rock,_Catoctin_Mountain_Park_-_NARA_-_7719758.jpg",
    capturedOn: "1995",
    edited: false,
    verified: true,
  },
  "graceham-moravian-church-thurmont": {
    file: "GracehamMoravianChGracehamMD-2.jpg",
    alt: "Graceham Moravian Church near Thurmont.",
    author: "Clariosophic",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:GracehamMoravianChGracehamMD-2.jpg",
    capturedOn: "1996-07-14",
    edited: false,
    verified: true,
  },
  "mount-airy-historic-district-mount-airy-2": {
    file: "Mount Airy downtown MD1.jpg",
    alt: "Main Street in the Mount Airy Historic District.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Mount_Airy_downtown_MD1.jpg",
    edited: false,
    verified: true,
  },
  "catoctin-creek-aqueduct-co-canal-jefferson": {
    file: "Catoctin Creek Aqueduct, C&O Canal, MD.jpg",
    alt: "Stone arches of Catoctin Creek Aqueduct on the C&O Canal.",
    author: "Zeete",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Catoctin_Creek_Aqueduct,_C%26O_Canal,_MD.jpg",
    capturedOn: "2023-09-05",
    edited: false,
    verified: true,
  },
  "record-street-home": {
    file: "Record Street Homes - panoramio.jpg",
    alt: "Historic brick facade of Record Street Home in Frederick.",
    author: "Art Anderson",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Record_Street_Homes_-_panoramio.jpg",
    edited: false,
    verified: true,
  },
  "grace-fellowship-church-brunswick": {
    file: "Grace Fellowship - Brunswick, Maryland.jpg",
    alt: "Grace Fellowship Church exterior in Brunswick.",
    author: "Farragutful",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Grace_Fellowship_-_Brunswick,_Maryland.jpg",
    edited: false,
    verified: true,
  },
};

export function wikimediaUrl(file: string, width = 1200): string {
  const encoded = encodeURIComponent(file);
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=${width}`;
}

/** Resolve reviewed local bytes before considering a Commons transport URL. */
export function curatedPhotoUrl(photo: WikimediaPhoto, width = 1200): string {
  return photo.localSrc ?? wikimediaUrl(photo.file, width);
}

export function getLandmarkPhoto(slug: string): WikimediaPhoto | null {
  const p = Object.hasOwn(LANDMARK_PHOTOS, slug) ? LANDMARK_PHOTOS[slug] : null;
  return p && p.verified ? p : null;
}

// Curated CC / public-domain HERO photos for each MUNICIPALITY (the /m town
// page), keyed by municipality slug. Same discipline as LANDMARK_PHOTOS: every
// entry is a real Commons file whose Special:FilePath URL returns 200, with
// verified:true, so a town shows ITSELF instead of the generic seasonal county
// hero. Empty until candidates are approved by eye (see
// scripts/fetch-town-photo-candidates.ts → docs/town-photo-candidates.md); an
// unknown/unverified slug returns null so the town header shows its own
// title and introduction. Photos must DEPICT the town (Main Street,
// downtown, the signature landmark/station) — never a generic small-town stock.
export const TOWN_PHOTOS: Record<string, WikimediaPhoto> = {
  // Each verified by eye (depicts the town) + Special:FilePath confirmed 200.
  frederick: {
    // Carroll Creek Promenade — the iconic downtown Frederick scene (the same
    // verified shot the landmark set uses). Reviewed by eye 2026-06-28.
    file: "Carroll Creek Park Frederick MD1.jpg",
    capturedOn: "2017-04-02",
    alt: "Carroll Creek Promenade in downtown Frederick, with brick buildings, the water feature, and spring blossoms along the creek.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Carroll_Creek_Park_Frederick_MD1.jpg",
    localSrc: "/images/towns/frederick.webp",
    modifications: "Resized and converted to WebP for display.",
    edited: true,
    verified: true,
  },
  brunswick: {
    file: "Brunswick 001.jpg",
    capturedOn: "2007-05-30",
    alt: "A downtown Brunswick, Maryland heritage mural depicting the town's railroad history, reading “Brunswick, MD · Founded 1787.”",
    author: "Bob Carney",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Brunswick_001.jpg",
    localSrc: "/images/towns/brunswick.webp",
    modifications: "Resized and converted to WebP for display.",
    edited: true,
    verified: true,
  },
  thurmont: {
    file: "Thurmont Town Square Park.jpg",
    capturedOn: "2012-05-31",
    alt: "Thurmont's town square park, with the town clock, a gazebo, and flower beds at the town center.",
    author: "CraigShipp.com Photos",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Thurmont_Town_Square_Park.jpg",
    localSrc: "/place-photos/thurmont-square-park-2012.jpg",
    modifications: "Resized and recompressed as JPEG.",
    edited: true,
    verified: true,
  },
  middletown: {
    file: "Middletown, Maryland historic district.jpg",
    capturedOn: "2008-11-27",
    alt: "Main Street in Middletown's historic district, with porch-fronted homes and the Catoctin ridge beyond.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Middletown,_Maryland_historic_district.jpg",
    localSrc: "/images/towns/middletown.webp",
    modifications: "Resized and converted to WebP for display.",
    edited: true,
    verified: true,
  },
  emmitsburg: {
    file: "Emmitsburg Pano.jpg",
    capturedOn: "2008-11-27",
    alt: "A panorama of Emmitsburg, Maryland, its church spires set below Catoctin Mountain.",
    author: "Vasiliy Meshko",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Emmitsburg_Pano.jpg",
    localSrc: "/images/towns/emmitsburg.webp",
    modifications: "Resized and converted to WebP for display.",
    edited: true,
    verified: true,
  },
  "new-market": {
    file: "New Market, Maryland.jpg",
    capturedOn: "2011-10-18",
    alt: "A Victorian antiques storefront on Main Street in New Market, Maryland, a town known for its antique shops.",
    author: "Dougtone",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:New_Market,_Maryland.jpg",
    localSrc: "/images/towns/new-market.webp",
    modifications: "Resized and converted to WebP for display.",
    edited: true,
    verified: true,
  },
  walkersville: {
    file: "Harris Farmhouse Walkersville, MD1.jpg",
    capturedOn: "2010-04-02",
    alt: "The historic brick Harris Farmhouse in Walkersville, Maryland, a bank barn beyond it.",
    author: "Acroterion",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_url: "https://commons.wikimedia.org/wiki/File:Harris_Farmhouse_Walkersville,_MD1.jpg",
    localSrc: "/place-photos/heritage-farm-park-harris-farmhouse-2010.jpg",
    modifications: "Resized and recompressed as JPEG.",
    edited: true,
    verified: true,
  },
};

export function getTownPhoto(slug: string): WikimediaPhoto | null {
  const p = TOWN_PHOTOS[slug];
  return p && p.verified ? p : null;
}
