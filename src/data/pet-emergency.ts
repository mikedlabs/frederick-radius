/**
 * Pet emergency care — hand-verified, never scraped.
 *
 * Beta-tester safety request (July 2026): "hospital" in a veterinary
 * practice's name says nothing about whether it runs an emergency room,
 * and a panicked owner wastes crisis minutes calling closed clinics.
 * This file is the county's verified answer, in tiers a stressed person
 * can act on:
 *
 *   er24    — a true around-the-clock emergency room. Go (or call en route).
 *   erHours — a real ER with LIMITED hours; the row carries them and any
 *             call-first policy from the facility.
 *
 * Every row was verified against the facility's OWN site (plus, for the
 * ERs, cross-confirmed by two independent local clinics' referral lists)
 * on the `verified` date. Re-verify before editing; when a claim can't be
 * confirmed, the honest move is to drop the row, not to guess. (BluePearl
 * Urgent Care left on Dec 22, 2026, because its site refused the visit.)
 * Regular clinics are deliberately NOT listed here. The Emergency page says
 * why, which is the actual safety information.
 */

export type PetCareTier = "er24" | "erHours";

export type PetCareFacility = {
  name: string;
  tier: PetCareTier;
  phone: string;
  address: string;
  town: string;
  /** Hours in the facility's own wording. */
  hours: string;
  /** Call-first / arrival policy, as the facility states it. */
  policy?: string;
  url: string;
  /** Which part of the area this serves best, for the card's quiet hint. */
  areaNote?: string;
  /** YYYY-MM-DD the facts on this row were last confirmed at the source. */
  verified: string;
};

export const PET_CARE_FACILITIES: PetCareFacility[] = [
  {
    name: "Partner Veterinary Emergency & Specialty Center",
    tier: "er24",
    phone: "(301) 200-8185",
    address: "7330 Guilford Dr",
    town: "Frederick",
    hours: "Open 24 hours a day, every day",
    url: "https://partnervesc.com/emergency-frederick/",
    verified: "2026-12-22",
  },
  {
    name: "CARE Veterinary Center",
    tier: "er24",
    phone: "(301) 662-2273",
    address: "1080 W Patrick St",
    town: "Frederick",
    hours: "Emergency care open 24/7",
    url: "https://www.thrivepetcare.com/locations/maryland/frederick/care-veterinary-center",
    verified: "2026-12-22",
  },
  {
    name: "Mountain View Animal Emergency",
    tier: "erHours",
    phone: "(301) 733-7339",
    address: "13810 Crayton Blvd",
    town: "Hagerstown",
    hours: "Daily, 10 a.m. to 2 a.m.",
    policy: "Call before you leave, so they can direct your pet's care.",
    areaNote: "Often the closer ER from Thurmont and Emmitsburg",
    url: "https://mountainviewemergency.com/",
    verified: "2026-12-22",
  },
];

/** 24/7 poison hotlines - national, staffed by veterinary toxicologists.
 *  Both charge a consultation fee; in a poisoning that call is still the
 *  right first move, and the case number they issue speeds up the ER. */
export const PET_POISON_LINES = [
  { name: "ASPCA Animal Poison Control", phone: "(888) 426-4435" },
  { name: "Pet Poison Helpline", phone: "(855) 764-7661" },
] as const;
