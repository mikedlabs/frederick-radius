import { NextResponse, type NextRequest } from "next/server";
import { MUNICIPALITIES } from "@/data/municipalities";
import { getSql } from "@/lib/db/client";
import { isSameOriginMutationRequest } from "@/lib/origin-check";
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
  if (!isSameOriginMutationRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin", message: "Cross-origin submissions are blocked." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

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

  // Attempt durable persistence to public.community_submissions when Postgres + migration 0046 exist.
  // Never claim "pending_review" if nothing was actually written to durable storage.
  let persisted = false;
  const sql = getSql();
  if (sql) {
    try {
      await sql`
        INSERT INTO public.community_submissions (
          submission_kind, submitted_url, extracted_title, extracted_venue,
          municipality, starts_at, raw_notes, content_hash, ip_hash, moderation_status
        ) VALUES (
          ${submissionKind},
          ${submittedUrl ?? null},
          ${resolvedTitle},
          ${venueName?.trim() || null},
          ${resolvedMunicipality},
          ${startsAt ?? null},
          ${flyerText?.slice(0, 1500) ?? null},
          ${contentHash},
          ${limitDecision.ipHash},
          'pending_review'
        )
        ON CONFLICT (content_hash) DO NOTHING
      `;
      persisted = true;
    } catch {
      persisted = false;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      persisted,
      moderationStatus: persisted ? "pending_review" : "draft_only",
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
    {
      status: persisted ? 201 : 200,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Submission-Persistence": persisted ? "database" : "draft-only",
      },
    },
  );
}
