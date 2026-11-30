"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  Coffee,
  Trees,
  Baby,
  ArrowRight,
  ArrowLeft,
  Home,
  Compass,
  Store,
  Check,
} from "lucide-react";
import RippleMark from "@/components/brand/RippleMark";
import { useMode, type Mode } from "@/hooks/useMode";
import { addSaved } from "@/hooks/useSaved";
import { setInterests } from "@/lib/personalize";
import { haptic } from "@/lib/haptics";

/**
 * WelcomeFlow — M8 first-run onboarding in two crisp steps.
 *
 * Sets the `fr_onboarded=1` cookie so returning visitors land directly on /today.
 * Completing the flow seeds 1 real Frederick County place + 1 upcoming event
 * into Saved so `/my-radius` opens rich on visit two.
 */
function markOnboarded(): void {
  document.cookie = "fr_onboarded=1; path=/; max-age=31536000; samesite=lax";
}

type Step = 1 | 2;

const MOOD_TILES: ReadonlyArray<{
  slug: string;
  label: string;
  caption: string;
  starterPlaceSlug: string;
  starterPlaceName: string;
  Icon: typeof Coffee;
  accentVar: string;
}> = [
  {
    slug: "food",
    label: "Eat & drink",
    caption: "Coffee, breweries, and local tables",
    starterPlaceSlug: "gravel-and-grind-frederick",
    starterPlaceName: "Gravel & Grind",
    Icon: Coffee,
    accentVar: "var(--app-brand)",
  },
  {
    slug: "outdoors",
    label: "Outdoors",
    caption: "Parks, creeks, and mountain trails",
    starterPlaceSlug: "carroll-creek-linear-park-frederick",
    starterPlaceName: "Carroll Creek Linear Park",
    Icon: Trees,
    accentVar: "var(--app-positive)",
  },
  {
    slug: "family",
    label: "With kids",
    caption: "Playgrounds, parks, and easy afternoons",
    starterPlaceSlug: "baker-park-frederick",
    starterPlaceName: "Baker Park",
    Icon: Baby,
    accentVar: "var(--app-cool)",
  },
];

export default function WelcomeFlow({
  starterEventSlug = null,
  starterEventTitle = null,
}: {
  starterEventSlug?: string | null;
  starterEventTitle?: string | null;
}) {
  const { setMode } = useMode();
  const [step, setStep] = useState<Step>(1);
  const [chosenMood, setChosenMood] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  function goToToday(): void {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/today");
  }

  const seedStarterSaves = useCallback(
    async (moodSlug: string | null) => {
      const tile =
        MOOD_TILES.find((m) => m.slug === moodSlug) ?? MOOD_TILES[0]!;
      try {
        await addSaved("place", tile.starterPlaceSlug);
        if (starterEventSlug) {
          await addSaved("event", starterEventSlug);
        }
      } catch {
        // Storage or Web Locks may be restricted; never block entry.
      }
    },
    [starterEventSlug],
  );

  const finish = useCallback(
    async (mode: Mode | null) => {
      if (finishing) return;
      setFinishing(true);
      haptic("success");
      if (chosenMood) setInterests([chosenMood]);
      if (mode) setMode(mode);
      await seedStarterSaves(chosenMood);
      markOnboarded();
      goToToday();
    },
    [chosenMood, finishing, seedStarterSaves, setMode],
  );

  const skip = useCallback(() => {
    haptic("light");
    if (chosenMood) setInterests([chosenMood]);
    markOnboarded();
    goToToday();
  }, [chosenMood]);

  const chooseMood = useCallback((slug: string) => {
    haptic("medium");
    setChosenMood(slug);
    setStep(2);
  }, []);

  const activeTile = MOOD_TILES.find((m) => m.slug === chosenMood) ?? MOOD_TILES[0]!;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      data-welcome-flow
      className="mx-auto flex min-h-dvh max-w-screen-sm flex-col justify-center px-6 py-10"
      style={{ color: "var(--app-ink)" }}
    >
      <div className="mb-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <RippleMark size={28} />
          <span className="font-brand text-[20px] leading-none tracking-[-0.03em]" style={{ color: "var(--app-ink)" }}>
            Frederick Radius
          </span>
        </div>
        <button
          type="button"
          onClick={skip}
          className="tap-44 inline-flex min-h-11 items-center rounded-[var(--app-radius-sm)] px-3 text-[13px] font-semibold"
          style={{ color: "var(--app-ink-2)" }}
        >
          Skip
        </button>
      </div>

      {/* Pacing indicator */}
      <div className="mb-6 flex items-center gap-2" aria-hidden>
        <StepDot active={step === 1} done={step > 1} />
        <StepDot active={step === 2} done={false} />
      </div>

      <header className="mb-6">
        <p
          className="telemetry-mono text-[11px] font-bold uppercase tracking-[0.1em]"
          style={{ color: "var(--app-ink-3)" }}
        >
          {step === 1 ? "Quick start · 1 of 2" : "Quick start · 2 of 2"}
        </p>
        <h1
          className="editorial-heading mt-1 text-[28px] font-extrabold leading-tight"
          style={{ color: "var(--app-ink)" }}
        >
          {step === 1
            ? "What are you in the mood for?"
            : "Do you live in Frederick County?"}
        </h1>
        <p
          className="mt-1.5 text-[14px] leading-relaxed"
          style={{ color: "var(--app-ink-2)" }}
        >
          {step === 1
            ? "Pick one to shape Today and start your Saved list with a local stop."
            : `We will save ${activeTile.starterPlaceName}${starterEventTitle ? ` and "${starterEventTitle}"` : ""} so Saved is ready when you open it.`}
        </p>
      </header>

      {step === 1 && (
        <ul className="space-y-2.5" aria-label="Pick a mood">
          {MOOD_TILES.map((m) => {
            const Icon = m.Icon;
            const isChosen = chosenMood === m.slug;
            return (
              <li key={m.slug}>
                <button
                  type="button"
                  onClick={() => chooseMood(m.slug)}
                  className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left"
                  style={{
                    borderColor: isChosen ? m.accentVar : "var(--app-border-strong)",
                    background: "var(--app-bg-elevated-solid)",
                  }}
                >
                  <span
                    aria-hidden
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--app-radius-md)]"
                    style={{ background: "var(--app-bg-sunken)", color: m.accentVar }}
                  >
                    <Icon className="h-5 w-5" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className="block text-[16px] font-bold leading-tight"
                      style={{ color: "var(--app-ink)" }}
                    >
                      {m.label}
                    </span>
                    <span
                      className="mt-0.5 block text-[13px]"
                      style={{ color: "var(--app-ink-2)" }}
                    >
                      {m.caption}
                    </span>
                  </span>
                  {isChosen ? (
                    <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} style={{ color: m.accentVar }} aria-hidden />
                  ) : (
                    <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-ink-3)" }} aria-hidden />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {step === 2 && (
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={finishing}
            onClick={() => void finish("resident")}
            className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left disabled:opacity-70"
            style={{
              borderColor: "var(--app-border-strong)",
              background: "var(--app-bg-elevated-solid)",
            }}
          >
            <span
              aria-hidden
              className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--app-radius-md)]"
              style={{ background: "var(--app-brand-tint-14)", color: "var(--app-link)" }}
            >
              <Home className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span
                className="block text-[16px] font-bold leading-tight"
                style={{ color: "var(--app-ink)" }}
              >
                Yes, I live here
              </span>
              <span className="mt-0.5 block text-[13px]" style={{ color: "var(--app-ink-2)" }}>
                Uses familiar local names with concise context.
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-ink-3)" }} aria-hidden />
          </button>

          <button
            type="button"
            disabled={finishing}
            onClick={() => void finish("visitor")}
            className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left disabled:opacity-70"
            style={{
              borderColor: "var(--app-border-strong)",
              background: "var(--app-bg-elevated-solid)",
            }}
          >
            <span
              aria-hidden
              className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--app-radius-md)]"
              style={{ background: "var(--app-cool-tint-14)", color: "var(--app-cool-text)" }}
            >
              <Compass className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span
                className="block text-[16px] font-bold leading-tight"
                style={{ color: "var(--app-ink)" }}
              >
                Just visiting
              </span>
              <span className="mt-0.5 block text-[13px]" style={{ color: "var(--app-ink-2)" }}>
                Adds local orientation and town context as you browse.
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-ink-3)" }} aria-hidden />
          </button>
        </div>
      )}

      <div className="mt-6 flex items-center justify-between gap-3">
        {step === 2 ? (
          <button
            type="button"
            onClick={() => setStep(1)}
            className="tap-44 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold"
            style={{ color: "var(--app-ink-2)" }}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            Back
          </button>
        ) : (
          <span aria-hidden />
        )}
        <button
          type="button"
          onClick={skip}
          className="tap-44 inline-flex min-h-11 items-center text-[13px] font-semibold underline-offset-4 hover:underline"
          style={{ color: "var(--app-ink-2)" }}
        >
          {step === 1 ? "Skip straight to Today" : "Skip the rest"}
        </button>
      </div>

      {step === 1 && (
        <div
          className="mt-10 border-t pt-5 text-[13.5px]"
          style={{ borderColor: "var(--app-border)", color: "var(--app-ink-2)" }}
        >
          <p className="flex flex-wrap items-center gap-1.5">
            <Store className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            <span>Own a business in Frederick County?</span>
            <Link
              href="/submit/place"
              className="tap-44 inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              style={{ color: "var(--app-link)" }}
            >
              Claim or add your listing <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5" strokeWidth={2.25} />
            </Link>
          </p>
        </div>
      )}
    </main>
  );
}

function StepDot({ active, done }: { active: boolean; done: boolean }) {
  return (
    <span
      className="block h-1.5 rounded-full transition-all"
      style={{
        width: active ? 24 : 8,
        background: done || active ? "var(--app-brand)" : "var(--app-border-strong)",
      }}
    />
  );
}
