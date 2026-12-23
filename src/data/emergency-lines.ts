import type { EmergencyRequestKind } from "@/lib/ask/emergency";
import { DEPARTMENTS, type DepartmentContact } from "./departments";
import { PET_CARE_FACILITIES } from "./pet-emergency";

const line = (slug: string, about?: string): DepartmentContact => {
  const found = DEPARTMENTS.find((department) => department.slug === slug)!;
  return about ? { ...found, about } : found;
};

/** Whom to call first for each emergency that a search can describe. The search
 * box and the search page show these with a call button above everything else. */
const LINES: Record<EmergencyRequestKind, readonly DepartmentContact[]> = {
  crisis: [line("suicide-crisis-988"), line("frederick-county-hotline"), line("emergency-911", "Call if someone is hurt or in danger now.")],
  abuse: [line("heartly-house"), line("emergency-911", "If you are in danger now, call. If you cannot speak, text 911."), line("abuse-neglect-reports")],
  fire: [line("emergency-911", "Get outside first, then call. If you cannot speak, text 911.")],
  "human-poison": [line("poison-control"), line("emergency-911", "Call if the person collapsed, has trouble breathing, or will not wake up.")],
  "human-emergency": [line("emergency-911", "Call for anything life-threatening. If you cannot speak, text 911.")],
  pet: PET_CARE_FACILITIES.filter(({ tier }) => tier === "er24").map(({ name, hours, address, town, url, phone }) => ({
    slug: phone, jurisdiction: "emergency", name, about: `${hours}. ${address}, ${town}.`, website: url, phone: phone.replace(/\D/g, ""),
  })),
  // The clinics themselves are the answer, and they are places.
  "urgent-care": [],
};

export const emergencyLines = (kind: EmergencyRequestKind | null): readonly DepartmentContact[] => kind ? LINES[kind] : [];
