import { queryWithoutSearchArea } from "@/lib/search/refinement";

export type EmergencyRequestKind = "crisis" | "abuse" | "fire" | "pet" | "human-poison" | "human-emergency" | "urgent-care";

/** Matches any of these phrases as whole words. */
const said = (...phrases: string[]) => new RegExp(`\\b(?:${phrases.join("|")})\\b`, "i");

const PERSON = "(?:son|daughter|child|kids?|children|baby|infant|newborn|toddler|teen(?:ager)?|boy|girl|husband|wife|boyfriend|girlfriend|mom|mother|dad|father|brother|sister|aunt|uncle|cousin|friend|roommate|neighbou?r|co-?worker|man|woman|guy|lady|someone|somebody|grand\\w+)";
const ANIMAL = "(?:dog|cat|pup|puppy|kitten|kitty|rabbit|bunny|pet)";
const BODY = "(?:own |left |right |lower |upper )?(?:head|face|back|neck|leg|arm|wrist|hand|foot|finger|toe|hip|shoulder|elbow|knee|ankle|rib|nose|eye|thumb|chin|shin)s?";

const HITS = "(?:'s|'re)? (?:is |are |just |keeps )*(?:hit(?:s|ting)?(?! me up)|beat(?:s|ing)?|punch(?:es|ed|ing)|slap(?:s|ped|ping)|kick(?:s|ed|ing)|hurt(?:s|ing)?|push(?:es|ed|ing)|shov(?:es|ed|ing)|chok(?:es|ed|ing)|strangl(?:es|ed|ing)|abus(?:es|ed|ing)|threaten(?:s|ed|ing))";
/** A lost game, a dented car and hurt feelings are no abuse. */
const VICTIM = "me(?! at (?:trivia|chess|pool|darts|bowling|golf|tennis|cards))|us|him|(?:our|the) (?:kids?|children|baby)|my (?!(?:\\w+ )?(?:car|truck|bike|house|fence|mailbox|dog|cat|seat|feelings|score|goal))";

const CRISIS = said(
  "suicid(?:e(?! (?:squad|prevention (?:walk|run|5k)))|al)", "(?:kill(?:ing)?|hang) (?:(?:my|him|her)self|themsel(?:f|ves))", "(?:cut(?:s|ting)|shoot) (?:my|him|her)self(?! (?:an?|some))",
  "end(?:ing)? (?:my (?:own )?life|it all)", "tak(?:e|ing) my (?:own )?life(?! (?:savings|back|to))",
  "(?:wants? to|wanna) die(?! (?:for|laughing|(?:my|his|her) (?:hair|shirt|shoes|jeans|clothes)))", "(?:i'?m|i am) going to die(?! (?:for|laughing))", "(?:want to be|wish (?:i|he|she) (?:was|were)) dead",
  // Where somebody would rather live is a housing question. "In this world" is not.
  "(?:don'?t|do not) (?:want to|wanna) (?:live(?! (?:downtown|there|near|next to|close to|far from|(?:by|on) an?|in (?:the |an? )?(?:city|country|county|suburbs|frederick|apartment|townhouse)|with (?:him|her|them|my (?:parents|husband|wife|mom|dad|ex)|(?:a )?roommates?)))|be alive|be here any ?more|exist)",
  "(?:no reason|nothing) to live", "(?:want|wants|going|thinking) (?:to|of|about) (?:hurt|harm|cut)(?:t?ing)? (?:my|him|her)self", "self[- ]?harm(?:ing)?", "need (?:someone|somebody) to talk to(?! about)",
  "crisis (?:line|hotline|lifeline|text line|cent(?:er|re)|counselor|help|services?(?! jobs))", "mobile crisis", "(?:mental health|psychiatric) (?:crisis|emergency|hotline|line|urgent care)", "frederick county hotline(?! (?:for|to)\\b)",
  "(?:call|text) 988", "988 (?:lifeline|hotline|line|number|crisis|text)", "^988(?=\\W*$)",
);
const ABUSE = said(
  "domestic (?:violence|abuse)(?! awareness)", "wom[ae]n'?s? shelters?", "shelters? for (?:abused |battered )?women(?! and )", "(?:dv|abuse) (?:shelter|hotline|help)", "heartly house(?! (?:gala|jobs|thrift))", "family violence", "traffick\\w+ hotline", "(?:human|sex) traffick(?:ing|ed)",
  "(?:sexual(?:ly)?|physically) (?:assault(?:ed)?|abused?)", "child abuse", "raped?", "molested", "being (?:abused|beaten)(?! at)", "(?:is|was|gets|getting) abusive",
  "(?:i|we|she|he) (?:was|were|am|is|got) (?:just )?(?:assaulted|attacked(?! by an? (?:dog|cat|animal))|being abused)",
  "abusive (?:husband|wife|partner|boyfriend|girlfriend|ex|parents?|dad|father|mom|mother|home|marriage|relationship)",
  // "She hit her head" is an injury. "He hits her" is not.
  `(?:husband|boyfriend|spouse|fianc[eé]e?|partner|ex|dad|father|parents?|stepdad|stepfather|brother|he|they)${HITS} (?:${VICTIM}|her)`,
  `(?:wife|girlfriend|mom|mother|(?:mother|father|brother|sister) in law|stepmom|she)${HITS} (?:${VICTIM})`,
  "(?:husband|wife|spouse|partner|boyfriend|girlfriend|ex|dad|father|mom|mother|stepdad|stepfather|brother|someone|somebody|man|guy|woman|stranger|neighbou?r) (?:just )?(?:attack(?:s|ed)|bit(?:es)?) (?:me|us|him|her|my)",
);
// It names what burns, so "Girl on Fire" stays a concert and a fire pit stays a fire pit.
const FIRE = said(
  "(?:house|home|apartment|building|kitchen|garage|barn|shed|basement|roof|deck|oven|stove|dryer|car|truck|trailer|woods|field|hair|clothes|shirt)(?:'s| is| are)? on fire", "caught (?:on )?fire",
  "(?:house|home|apartment|building|kitchen|garage|barn|brush|chimney|electrical|grease|dryer) fire(?! (?:station|company|hall|department|damage|insurance|restoration|safety|extinguishers?|suppression|codes?|alarms?|doors?|pits?|inspections?|prevention|permits?|cleanup|history))",
  "fire in (?:my|our) (?:house|home|kitchen|apartment|garage|basement|oven|yard|woods)", "there(?:'?s| is) a fire(?! (?:pit|place|station|hall|house|truck|company|engine|sale|works|hydrant|drill))",
  "(?:house|home|apartment|building|kitchen|garage) is burning", "smoke in (?:(?:my|our|the) (?:house|home|apartment)|(?:my|our) (?:kitchen|basement))", "burning smell", "smell(?:s|ing)? something burning",
  "smell(?:s|ing)? (?:like |of )?(?:natural )?(?:gas|smoke|burning)", "smell(?:s|ing)? (?:propane|rotten eggs?)", "rotten eggs? smell(?! in (?:my |the )?(?:well )?water)",
  "(?:gas|propane) (?:is )?(?:leak(?:s|ing)?|smell|odor)", "(?:stove|oven|furnace|heater|pipe|line) is leaking gas", "gas line (?:is )?(?:broke|broken)",
  "(?:smoke|fire|co|carbon monoxide) (?:alarm|detector)s? (?:is |are |keeps? )?(?:going|went) off", "co (?:alarm|detector)s? (?:is |keeps? )?beeping",
  // Only shopping for a detector is exempt. Anything else about it may be a sounding alarm.
  "carbon monoxide(?! (?:detectors?|alarms?)(?:\\s*$| (?:near|for|store|batter\\w+|install\\w*|price|sale|replacement)))",
);
const POISON = said(
  "poison(?:ed|ing)?(?! (?:ivy|oak|sumac))", "toxic(?:ity)?(?! (?:waste|algae|relationships?|paint (?:disposal|recycling|drop)))", "overdos(?:e|ed|ing)(?! (?:response |awareness |prevention )?(?:training|class|awareness|prevention))", "swallowed", "ingested",
  "(?:ate|drank|got into) (?:(?:a|an|my|his|her|the|some|too many|all|of|bottle|bunch|button) )*(?:bleach|pills?|(?:tide|laundry|dishwasher) pods?|detergent|dish soap|antifreeze|medications?|medicine|tylenol|(?:rat )?poison|rat bait|cleaning fluid|windex|wild mushrooms?|batter(?:y|ies))", "(?:mushrooms?|berries) from (?:a|the|my|our) (?:bush|yard|woods)",
  // An adult who took a medicine is fine. A child who took somebody else's is not.
  "took (?:way )?too (?:many|much)(?! (?:time|photos?|pictures?|pics|space|money))", "(?:child|kid|toddler|baby|son|daughter) (?:just )?took (?:my|our|some|the|a) (?:pills?|medications?|medicine|meds)",
  `${PERSON} (?:just )?(?:ate|got into) (?:(?:an?|my|some|the) )*(?:edibles?|(?:weed|thc) gumm(?:y|ies))`, "snake ?bites?", "bit(?:ten)? by a snake",
);
/** Food that a person may eat and a dog or a cat may not. */
const PET_POISON = said("(?:ate|eaten|swallowed|got into)\\b[^.?!]{0,30}\\b(?:chocolates?|grapes?|raisins?|xylitol|gum|onions?|lil(?:y|ies))");
/** A body that is failing needs 911 before any other line. */
const FAILING = [
  "(?:trouble|difficulty|hard time) breathing", "(?:not|isn'?t|stopped|barely) breathing", "can(?:not| not|'?t) breathe?", "(?:hard|struggling) to breathe",
  "choking(?! hazard)", "collapsed", "unconscious(?! bias)", "unresponsive", "passed out", "won'?t wake", "not waking", "can(?:not|'?t) (?:be (?:woken|awakened)|wake (?:up )?(?:him|her|them|my|our|the))", "seizures?(?! (?:friendly|support|dog))", "seizing",
  "bleeding (?:a lot|badly|heavily|profusely|out)", `(?:lips|face|skin|he|she|and is|${PERSON})(?:'s| is| are)? turn(?:ing|ed) blue`, `(?:he|she|and|${PERSON})(?:'s not| is not| isn'?t) (?:moving|responding)(?! on\\b)`,
];
const DYING = said(...FAILING);
const LIFE_THREATENING = said(
  ...FAILING,
  "emergency room", "nearest er", "hospital er", "medical emergency", "911(?! (?:memorial|remembrance|ceremony|heroes|stair|dispatcher jobs))", "(?:^|(?:an|the|call|need|get|send) )ambulance(?! (?:company|corps|museum|jobs?|bingo))",
  "(?:in|have|having|is|it's|there's) an emergency", "emergency (?:phone )?(?:numbers?|contacts?|services)", "emergency help(?! (?:paying|with (?:my )?(?:the )?(?:rent|bills?|food|housing|utilit\\w+|electric)))",
  `(?:he|she|${PERSON})(?:'s| is)? going to die(?! (?:for|laughing))`, "(?:shot|hung|hanged) (?:my|him|her)self", "heart attack(?! grill)", "stroke(?! (?:support|survivors?|recovery|rehab(?:ilitation)?|awareness|order|of))",
  "short(?:ness)? of breath", "can(?:not|'?t) catch (?:my|his|her) breath", "chest (?:pains?|hurts|tightness|pressure)", "pain in (?:my|his|her) chest", "fainted(?! goat)", "asthma attack", "anaphyla(?:xis|ctic)", "allergic reaction", "throat is (?:closing|swelling)",
  "(?:uncontrolled|severe) bleeding", "(?:won'?t|can'?t) stop (?:the )?bleeding", "bleeding won'?t stop", "(?:vomiting|coughing up|throwing up) blood",
  "stabbed", "gun ?shot wounds?", "(?:been|got) shot", "(?:he|she|someone|somebody|i) (?:was|is) shot", "shots fired", "(?:active shooter|school shooting)(?! (?:training|drill|class))", "there(?:'?s| is) a shooter",
  "break(?:ing)? into my (?:house|home|apartment)(?! (?:brewing|improvement))", "has a gun(?! (?:range|show|shop|store|club|safe|raffle))", `attacking (?:me|us|him|her|my ${PERSON})`, "(?:man|guy|someone|somebody|car) is following me(?! on\\b)", `(?:trying|threaten(?:s|ed|ing)|wants?) to kill (?:me|us|him|her|my ${PERSON})`,
  "drowning(?! in (?:debt|bills|work))", "electrocuted", "hit by (?:an? )?(?:car|truck|bus|train)(?! (?:tour|band))", "(?:is|am|i'?m|she'?s|wife|going|gone|went) (?:in|into) labor(?! and delivery)", "(?:my|her) water (?:just )?broke(?! pipe)",
  // Nobody has to leave the house for a line in the street. Everybody has to stay away from it.
  "downed (?:power )?(?:lines?|wires?)", "power lines? (?:is |are )?down", "wires? (?:is |are )?down",
  "(?:accident|crash|wreck)\\b[^.?!]{0,40}\\b(?:hurt|trapped|injured|with injuries)",
);
/** The hospital itself, and not brunch near it or its thrift shop. */
const HOSPITAL = /^(?:(?:where(?:'s| is)?|what(?:'s| is)?|which|find|nearest|closest|the|an?|is|there|frederick|county|local|open|emergency|24(?:\/7|[- ]hours?)) )*(?:hospitals?|emergency|er)(?: (?:near me|near frederick|nearby|to me|is|nearest|closest|in|frederick|county|md|phone|number|address|directions|location|open|closed|hours|now|right|today|tonight|on))*\W*$/i;
const URGENT_CARE = said(
  "urgent care", "(?:broken|broke|fractured|sprained|twisted) (?:my |his |her |its |the |an? )?(?:arm|leg|wrist|ankle|finger|toe|nose|hand|foot|elbow|collarbone|rib)", "(?:arm|leg|wrist|ankle|finger|toe|nose|hand|foot) is (?:broken|fractured)", "sprain", "stitches(?! (?:yarn|fabric|shop|store))",
  "(?:is|are|keeps|still|started) bleeding", `(?:cut|hit|hurt) (?:my|his|her) ${BODY}`, "cut (?:my|him|her)self",
  "(?:dog|cat|animal|spider|tick) bites?", `(?:bit|bitten|attacked) (?:me|him|her|by|my ${PERSON})`,
);
const PET = said(`${ANIMAL}s?`, "(?:pupp|kitt|bunn)ies", "animals?", "veterinary", "vets?");
/** The animal is the patient. Somebody whom a dog bit is not. */
const PET_PATIENT = said(`${ANIMAL}(?:'s| is| has| was| had| can'?t| won'?t| isn'?t| got| hit| just| keeps| broke| collapsed| passed)`);
/** A person who was bitten, or who swallowed something, is no animal's patient. */
const PERSON_HURT = said(
  `(?:bit|bitten|biting|attack(?:s|ed|ing)|mauled) (?:me|us|(?:my |our |an? |the )?${PERSON})`, `${ANIMAL} (?:just |has )?(?:bit|bitten) (?:him|her)`,
  `(?:i|${PERSON}) (?:(?:just|has|is|was|got|been|accidentally) )*(?:bitten|attacked|swallowed|ingested|choking|bleeding|unconscious|collapsed|passed out|not breathing|having an?)`,
  `${PERSON} (?:just |accidentally )?(?:ate|drank)`, `(?:i|${PERSON}) (?:just |accidentally )?(?:ate|drank|took) (?:the |our |my )?${ANIMAL}(?:'?s)? (?:pills?|medicine|medication|meds|poison)`,
);
const PET_HELP = said(
  "emergency (?:animal |pet )?(?:vets?|veterinar\\w+)", "24(?:/7|[- ]?h(?:ou)?rs?) (?:emergency )?(?:vets?(?! (?:tech|school))|veterinar\\w+|(?:animal|pet) hospitals?)", "after[- ]hours vets?", "(?:vet(?:erinary)?|(?:animal|pet) hospital) (?:emergency|er)",
  `${ANIMAL}(?:'s| is)? (?:dying|going to die)(?! (?:to|for))`, "(?:animal|pet) er", "(?:pet|animal|dog|cat) emergency", "pet poison", "emergency (?:pet|animal) (?:care|clinic|hospital)",
  "(?:pets?|dogs?|cats?|animals?|vet|veterinary) urgent care", "urgent care (?:for )?(?:my |an? )?(?:pets?|dogs?|cats?|animals?|puppy|kitten)",
);
/** "I can't breathe and I want to die" is said in a panic too. The crisis lines stand over 911 then. */
const I_CANNOT_BREATHE = /\bi (?:feel like i )?can(?:not| not|'?t) breathe?\b/i;

/** Everyday words that hold an emergency's words. People choke on hot dogs, and
 *  no vet can help them. A "non-emergency number" is the police office, and a
 *  dog bite is reported to Animal Control. */
const EVERYDAY = new RegExp(`\\b(?:${[
  "hot ?dogs?", "non[- ]?emergency", "non[- ]?toxic", "dental urgent care", "porsche 911", "cross[- ]?stitch(?:es)?", "(?:pregnancy|housing|energy|food) crisis", "homeless shelters? for (?:women|men|families)",
  "(?:outage|edison|water|sewer|electric|power) emergency", "emergency number for (?:a )?power outages?", "report(?:ing)? (?:an? )?(?:dog|cat|animal) bites?", "(?:dog|cat|animal) bite reports?", "(?:breast|back|brush|golf|butterfly|2|two|4|four)[- ]?strokes?",
].join("|")})\\b`, "gi");

/** Safety-sensitive requests bypass fuzzy search and the model, and nothing
 * else in the question may hide them. Ordering is deliberate: a failing body
 * comes before the reason for it, a fire before both because everybody has to
 * get out, pet poison needs a veterinary toxicologist, not the human poison
 * line, and an ordinary "urgent care" lookup is not labeled an ER. */
export function emergencyRequestKind(query: string): EmergencyRequestKind | null {
  const q = query.replace(/[\u2018\u2019]/g, "'").replace(EVERYDAY, " ").replace(/\s+/g, " ");
  const animal = PET.test(q) && !PERSON_HURT.test(q);
  if (DYING.test(q) && !animal && !FIRE.test(q) && !(CRISIS.test(q) && I_CANNOT_BREATHE.test(q))) return "human-emergency";
  if (CRISIS.test(q)) return "crisis";
  if (FIRE.test(q)) return "fire";
  if (PET_HELP.test(q) || (animal && (POISON.test(q) || PET_POISON.test(q) || (PET_PATIENT.test(q) && (LIFE_THREATENING.test(q) || URGENT_CARE.test(q)))))) return "pet";
  if (POISON.test(q)) return "human-poison";
  if (LIFE_THREATENING.test(q) || HOSPITAL.test(q.trim())) return "human-emergency";
  if (ABUSE.test(q)) return "abuse";
  return URGENT_CARE.test(q) ? "urgent-care" : null;
}

/** The places to list under the number to call, as a search. Null when only the
 * number helps, because a gas station is no answer to "gas leak" and an ordinary
 * clinic is none for a poisoned dog. The two animal ERs are numbers to call. */
export function emergencyPlaces(query: string, kind: EmergencyRequestKind): string | null {
  // The area, "open now" and a clinic's own name narrow the list. Any other word ("for kids", "strep throat") brings escape rooms and car care.
  if (kind === "urgent-care" &&
      /^(?:(?:i|need|find|where|what|which|is|there|the|an?|best|nearest|closest|open|frederick|health|toll|house|primary|and) )*urgent care(?: (?:near me|nearby|is|open|right|now|today|tonight|late|hours|frederick|county|md))*\W*$/i.test(queryWithoutSearchArea(query))) return query;
  return kind === "urgent-care" ? "urgent care" : kind === "human-emergency" ? "emergency room" : null;
}

/** A search for "urgent care" also finds a car care shop by the one word. */
export const canHelpWith = (kind: EmergencyRequestKind, name: string): boolean => kind !== "urgent-care" || /\burgent care\b/i.test(name);
