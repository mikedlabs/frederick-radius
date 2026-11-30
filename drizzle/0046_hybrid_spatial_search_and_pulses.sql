-- 0046_hybrid_spatial_search_and_pulses.sql
--
-- Sovereign PostGIS + pgvector hybrid spatial-semantic search, provenance
-- tracking, TTL-decaying 1-tap field pulses, and moderated community intake.
-- Additive, lock-bounded, and idempotent. Apply by hand after 0045 per drizzle/README.md.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- 1. Provenance, full-text tsvector, and pgvector columns on public.places
ALTER TABLE public.places
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'curated',
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS confidence_score numeric(4,3) NOT NULL DEFAULT 0.900,
  ADD COLUMN IF NOT EXISTS content_hash text,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS embedding extensions.vector(1536);

ALTER TABLE public.places
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(category_slug, '') || ' ' || coalesce(municipality_slug, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(short_blurb, '') || ' ' || coalesce(address, '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS places_search_tsv_gin_idx
  ON public.places USING gin (search_tsv);

CREATE INDEX IF NOT EXISTS places_embedding_hnsw_idx
  ON public.places USING hnsw (embedding extensions.vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS places_municipality_status_idx
  ON public.places (municipality_slug, status)
  WHERE deleted_at IS NULL;

-- 2. Waze-style 1-tap expiring Field Pulses (zero open-text comment threads)
CREATE TABLE IF NOT EXISTS public.field_pulses (
  id             bigserial   PRIMARY KEY,
  entity_kind    text        NOT NULL,
  entity_slug    text        NOT NULL,
  signal_type    text        NOT NULL,
  municipality   text,
  ip_hash        text        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  CONSTRAINT field_pulses_entity_kind_check
    CHECK (entity_kind IN ('place', 'event', 'garage')),
  CONSTRAINT field_pulses_signal_type_check
    CHECK (signal_type IN (
      'packed_now',
      'patio_open',
      'live_music_started',
      'garage_full',
      'flag_hours'
    )),
  CONSTRAINT field_pulses_ip_hash_check
    CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT field_pulses_ttl_check
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '6 hours')
);

CREATE INDEX IF NOT EXISTS field_pulses_active_entity_idx
  ON public.field_pulses (entity_kind, entity_slug, expires_at DESC);

ALTER TABLE public.field_pulses ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.field_pulses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.field_pulses TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.field_pulses TO service_role;

DROP POLICY IF EXISTS field_pulses_public_read_unexpired ON public.field_pulses;
CREATE POLICY field_pulses_public_read_unexpired
  ON public.field_pulses
  FOR SELECT
  TO anon, authenticated
  USING (expires_at > now());

-- 3. Community Flyer / URL Submission Drafts (moderated pending_review queue)
CREATE TABLE IF NOT EXISTS public.community_submissions (
  id                bigserial   PRIMARY KEY,
  submission_kind   text        NOT NULL DEFAULT 'event_url',
  submitted_url     text,
  extracted_title   text        NOT NULL,
  extracted_venue   text,
  municipality      text,
  starts_at         timestamptz,
  ends_at           timestamptz,
  raw_notes         text,
  content_hash      text        NOT NULL,
  ip_hash           text        NOT NULL,
  moderation_status text        NOT NULL DEFAULT 'pending_review',
  created_at        timestamptz NOT NULL DEFAULT now(),
  reviewed_at       timestamptz,
  CONSTRAINT community_submissions_kind_check
    CHECK (submission_kind IN ('event_url', 'flyer_text', 'venue_tip')),
  CONSTRAINT community_submissions_status_check
    CHECK (moderation_status IN ('pending_review', 'approved', 'rejected')),
  CONSTRAINT community_submissions_ip_hash_check
    CHECK (ip_hash ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS community_submissions_content_hash_uq
  ON public.community_submissions (content_hash);

ALTER TABLE public.community_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.community_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_submissions TO service_role;

-- 4. Unified PostGIS + tsvector + pgvector Hybrid Spatial Search RPC (<30ms target)
CREATE OR REPLACE FUNCTION public.search_radius_hybrid(
  p_query           text DEFAULT NULL,
  p_lng             double precision DEFAULT -77.4105,
  p_lat             double precision DEFAULT 39.4143,
  p_radius_m        double precision DEFAULT 16000,
  p_municipality    text DEFAULT NULL,
  p_query_embedding extensions.vector(1536) DEFAULT NULL,
  p_limit           integer DEFAULT 24
)
RETURNS TABLE (
  slug             text,
  name             text,
  category         text,
  municipality     text,
  address          text,
  lng              double precision,
  lat              double precision,
  distance_m       double precision,
  lexical_score    double precision,
  semantic_score   double precision,
  hybrid_score     double precision,
  confidence_score numeric(4,3)
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_catalog
AS $function$
  WITH origin AS (
    SELECT extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography AS geog,
           CASE
             WHEN p_query IS NOT NULL AND btrim(p_query) <> ''
               THEN websearch_to_tsquery('english', btrim(p_query))
             ELSE NULL
           END AS tsq
  ),
  scored AS (
    SELECT
      p.slug,
      p.name,
      p.category_slug AS category,
      p.municipality_slug AS municipality,
      p.address,
      p.lng,
      p.lat,
      extensions.st_distance(p.location, o.geog) AS distance_m,
      CASE
        WHEN o.tsq IS NOT NULL AND p.search_tsv @@ o.tsq
          THEN ts_rank_cd(p.search_tsv, o.tsq)::double precision
        WHEN p_query IS NOT NULL AND p.name ILIKE ('%' || btrim(p_query) || '%')
          THEN 0.35::double precision
        ELSE 0.0::double precision
      END AS lexical_score,
      CASE
        WHEN p_query_embedding IS NOT NULL AND p.embedding IS NOT NULL
          THEN greatest(0.0, 1.0 - (p.embedding OPERATOR(extensions.<=>) p_query_embedding))::double precision
        ELSE 0.0::double precision
      END AS semantic_score,
      p.confidence_score
    FROM public.places p
    CROSS JOIN origin o
    WHERE p.status = 'active'
      AND p.deleted_at IS NULL
      AND extensions.st_dwithin(p.location, o.geog, greatest(250.0, least(p_radius_m, 65000.0)))
      AND (p_municipality IS NULL OR p.municipality_slug = p_municipality)
      AND (
        o.tsq IS NULL
        OR p.search_tsv @@ o.tsq
        OR p.name ILIKE ('%' || btrim(p_query) || '%')
        OR (p_query_embedding IS NOT NULL AND p.embedding IS NOT NULL)
      )
  )
  SELECT
    s.slug,
    s.name,
    s.category,
    s.municipality,
    s.address,
    s.lng,
    s.lat,
    round(s.distance_m::numeric, 1)::double precision AS distance_m,
    round(s.lexical_score::numeric, 4)::double precision AS lexical_score,
    round(s.semantic_score::numeric, 4)::double precision AS semantic_score,
    round((
      (s.lexical_score * 0.50) +
      (s.semantic_score * 0.30) +
      (greatest(0.0, 1.0 - (s.distance_m / greatest(1000.0, p_radius_m))) * 0.20)
    )::numeric, 4)::double precision AS hybrid_score,
    s.confidence_score
  FROM scored s
  ORDER BY hybrid_score DESC, s.distance_m ASC, s.slug ASC
  LIMIT greatest(1, least(coalesce(p_limit, 24), 60));
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.search_radius_hybrid(
  text, double precision, double precision, double precision, text, extensions.vector, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_radius_hybrid(
  text, double precision, double precision, double precision, text, extensions.vector, integer
) TO service_role;

COMMENT ON TABLE public.field_pulses IS
  'TTL-decaying 1-tap venue/event/garage crowd signals. Public reads see unexpired rows only; service_role writes.';
COMMENT ON TABLE public.community_submissions IS
  'Zod-validated event URL and flyer intake queue held in pending_review until verified.';

COMMIT;
