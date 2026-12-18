"use client";

import { Button } from "@/components/ui/Button";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { ChevronRight } from "lucide-react";
import { getScope, parseScope, scopeToParam, subscribeScopeChange, type Scope } from "@/lib/scope";

/** Carry the active URL lens without making the cached Today page dynamic. */
export function tonightEntryHref(rawScope: string | null, storedScope: Scope | null): string {
  const scope = parseScope(rawScope) ?? storedScope;
  return scope ? `/today/tonight?intent=dinner&in=${scopeToParam(scope)}` : "/tonight";
}

const subscribe = (onChange: () => void) => subscribeScopeChange(() => onChange());

export default function TodayPlanTonightLink() {
  const params = useSearchParams();
  const storedScope = useSyncExternalStore(subscribe, getScope, () => null);
  return (
    <Button
      variant="quiet"
      href={tonightEntryHref(params.get("in"), storedScope)}
      prefetch={false}
      className="mt-1 gap-1.5 px-0 text-body"
      style={{ color: "var(--app-link)" }}
      iconRight={<ChevronRight aria-hidden className="h-4 w-4" />}
    >
      Plan tonight
    </Button>
  );
}
