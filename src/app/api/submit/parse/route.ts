import { NextResponse, type NextRequest } from "next/server";
import { MUNICIPALITIES } from "@/data/municipalities";
import {
  CommunitySubmissionSchema,
  checkSlidingWindowRateLimit,
  parseJsonBodyWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";
import { computeCanonicalContentHash } from "@/lib/spatial/hybridSearch";

function inferMunicipalityFromText(text: string): string {
  const lower = text.toLowerCase();
  for (const m of MUNICIPALITIES) {
    if (lower.includes(m.slug.replace("-", " ")) || lower.includes(m.name.toLowerCase())) {
      return m.slug;
    }
  }
  return "frederick";
}

function extractTitleFromPayload(url?: string, flyerText?: string, explicitTitle?: string): string {
  if (explicitTitle && explicitTitle.trim().length >= 3) return explicitTitle.trim();
  if (flyerText) {
    const firstLine = flyerText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 4 && l.length <= 120);
    if (firstLine) return firstLine;
  }
  if (url) {
    try {
      const parsed = new URL(url);
      const slugSeg = parsed.pathname
        .split("/")
        .filter(Boolean)
        .at(-1);
      if (slugSeg) {
        return slugSeg
          .replace(/[-_]+/g, " ")
          .replace(/\b\w/g, (ch) => ch.toUpperCase())
          .slice(0, 100);
      }
    } catch {
      // Fallback below
    }
  }
  return "Community Event Draft";
}

export async function POST(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:submit:parse",
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = await parseJsonBodyWithZod(request, CommunitySubmissionSchema);
  if (!parsed.ok) return parsed.response;

  const { submissionKind, submittedUrl, flyerText, title, venueName, municipality, startsAt } =
    parsed.data;
  if (!submittedUrl && !flyerText && !title) {
    return NextResponse.json(
      {
        ok: false,
        error: "empty_submission",
        message: "Provide an event URL, flyer text, or event title.",
      },
      { status: 400 },
    );
  }

  const combinedText = [title ?? "", venueName ?? "", flyerText ?? "", submittedUrl ?? ""].join(" ");
  const resolvedTitle = extractTitleFromPayload(submittedUrl, flyerText, title);
  const resolvedMunicipality = municipality?.trim() || inferMunicipalityFromText(combinedText);
  const contentHash = computeCanonicalContentHash({
    submissionKind,
    submittedUrl: submittedUrl ?? null,
    resolvedTitle,
    resolvedMunicipality,
    startsAt: startsAt ?? null,
  });

  return NextResponse.json(
    {
      ok: true,
      moderationStatus: "pending_review",
      draft: {
        submissionKind,
        title: resolvedTitle,
        venueName: venueName?.trim() || null,
        municipality: resolvedMunicipality,
        submittedUrl: submittedUrl ?? null,
        startsAt: startsAt ?? null,
        contentHash,
      },
    },
    { status: 201, headers: { "Cache-Control": "private, no-store" } },
  );
}
