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
import { getInterests, setInterests } from "@/lib/personalize";
import { haptic } from "@/lib/haptics";

function markOnboarded(): void {
  document.cookie = "fr_onboarded=1; path=/; max-age=31536000; samesite=lax";
}

type Step = 1 | 2;

const MOOD_TILES: ReadonlyArray<{
  slug: string;
  label: string;
  caption: string;
  Icon: typeof Coffee;
  accentVar: string;
}> = [
  {
    slug: "food",
    label: "Eat & drink",
    caption: "Coffee, breweries, and local tables",
    Icon: Coffee,
    accentVar: "var(--app-brand)",
  },
  {
    slug: "outdoors",
    label: "Outdoors",
    caption: "Parks, creeks, and mountain trails",
    Icon: Trees,
    accentVar: "var(--app-positive)",
  },
  {
    slug: "family",
    label: "With kids",
    caption: "Playgrounds, parks, and easy afternoons",
    Icon: Baby,
    accentVar: "var(--app-cool)",
  },
];

export default function WelcomeFlow() {
  const { setMode, mounted } = useMode();
  const [step, setStep] = useState<Step>(1);
  const [chosenMood, setChosenMood] = useState<string | null>(null);

  function finish(mode: Mode) {
    haptic("success");
    if (chosenMood) setInterests([...getInterests(), chosenMood]);
    setMode(mode);
    markOnboarded();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/today");
  }

  const chooseMood = useCallback((slug: string) => {
    haptic("medium");
    setChosenMood(slug);
    setStep(2);
  }, []);

  return (
    <main
      id="main-content"
      tabIndex={-1}
      data-welcome-flow
      className="mx-auto flex min-h-dvh max-w-screen-sm flex-col justify-center px-4 py-6 sm:px-6 sm:py-10"
      style={{ color: "var(--app-ink)" }}
    >
      <div className="mb-6">
        <div className="flex items-center gap-2.5">
          <RippleMark size={28} />
          <span className="font-brand text-[20px] leading-none tracking-[-0.03em]" style={{ color: "var(--app-ink)" }}>
            Frederick Radius
          </span>
        </div>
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
          aria-live="polite" className="editorial-heading mt-1 text-[1.75rem] font-extrabold leading-tight [overflow-wrap:anywhere]"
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
            ? "Choose an interest for Today. You can add more in Settings."
            : "You can change this anytime in Settings."}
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
                  disabled={!mounted}
                  onClick={() => chooseMood(m.slug)}
                  className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left [overflow-wrap:anywhere]"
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
            onClick={() => finish("resident")}
            className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left [overflow-wrap:anywhere]"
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
            onClick={() => finish("visitor")}
            className="tactile-press flex min-h-16 w-full items-center gap-3.5 rounded-[var(--app-radius-lg)] border px-4 py-3.5 text-left [overflow-wrap:anywhere]"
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
        <Link
          href="/today"
          prefetch={false}
          onClick={markOnboarded}
          className="tap-44 inline-flex min-h-11 items-center text-[13px] font-semibold underline-offset-4 hover:underline"
          style={{ color: "var(--app-ink-2)" }}
        >
          {step === 1 ? "Skip straight to Today" : "Skip setup"}
        </Link>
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
              Add or fix your listing <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5" strokeWidth={2.25} />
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
