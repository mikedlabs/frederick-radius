import type { PlanInputs } from "@/lib/plan/plan-token";

export type OutingStarterMode = "now" | "afternoon" | "evening";

export type OutingStarter = {
  id: string;
  label: string;
  audience: PlanInputs["audience"];
  vibe: PlanInputs["vibe"];
  duration_hours: PlanInputs["duration_hours"];
  startMode: OutingStarterMode;
  area: string;
  /** Optional tight distance cap (meters) for walkable presets. */
  max_distance_m?: number;
  /** Optional budget preference grounded in PlanInputs. */
  budget?: PlanInputs["budget"];
  /** Optional local-only filter grounded in PlanInputs. */
  local_only?: PlanInputs["local_only"];
};

/**
 * Curated one-tap outing presets for /plan, inspired by the original
 * field-guide collections and beta feedback scenarios. Each preset maps
 * cleanly to existing grounded PlanInputs and live venue hours.
 */
export const OUTING_STARTERS: readonly OutingStarter[] = [
  {
    id: "walkable-date-night",
    label: "Walkable date night",
    audience: "date",
    vibe: "food",
    duration_hours: 3,
    startMode: "evening",
    area: "frederick",
    max_distance_m: 1_200,
  },
  {
    id: "quiet-solo-coffee",
    label: "Quiet solo coffee",
    audience: "solo",
    vibe: "easy",
    duration_hours: 2,
    startMode: "now",
    area: "frederick",
  },
  {
    id: "rainy-day-indoors",
    label: "Rainy day indoors",
    audience: "friends",
    vibe: "cultural",
    duration_hours: 3,
    startMode: "now",
    area: "frederick",
  },
  {
    id: "out-of-town-visitors",
    label: "Out-of-town visitors",
    audience: "visitor",
    vibe: "cultural",
    duration_hours: 4,
    startMode: "afternoon",
    area: "frederick",
  },
  {
    id: "kid-energy-outing",
    label: "Kid energy outing",
    audience: "family",
    vibe: "active",
    duration_hours: 3,
    startMode: "now",
    area: "county",
  },
  {
    id: "budget-friendly",
    label: "Budget-friendly outing",
    audience: "friends",
    vibe: "easy",
    duration_hours: 3,
    startMode: "afternoon",
    area: "frederick",
    budget: "value",
  },
  {
    id: "solo-lunch",
    label: "Solo lunch",
    audience: "solo",
    vibe: "food",
    duration_hours: 2,
    startMode: "now",
    area: "frederick",
    max_distance_m: 1_200,
  },
  {
    id: "sunset-creek-walk",
    label: "Sunset & creek walk",
    audience: "date",
    vibe: "outdoors",
    duration_hours: 2,
    startMode: "evening",
    area: "frederick",
    max_distance_m: 1_600,
  },
  {
    id: "local-favorites",
    label: "Local favorites",
    audience: "friends",
    vibe: "cultural",
    duration_hours: 3,
    startMode: "afternoon",
    area: "county",
    local_only: true,
  },
] as const;
