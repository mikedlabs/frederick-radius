"use client";

import { createContext } from "react";

// Do not repeat the occurrence already shown or flagged for confirmation above the shortlist.
export const PlannedEvent = createContext<string | null>(null);
