-- Existing Phase 05 rows remain private/inert; new rows must carry a consented operation ID.
CREATE TABLE public_campaign_catalog (
  id uuid PRIMARY KEY REFERENCES recruitment_campaigns(id) ON DELETE RESTRICT,
  public_label text NOT NULL CHECK (length(public_label) BETWEEN 1 AND 120),
  attribution text NOT NULL CHECK (attribution IN ('unverified','possible_impersonation')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE reports DROP CONSTRAINT reports_state_check;
ALTER TABLE reports ADD CONSTRAINT reports_workflow CHECK (state IN ('draft','queued','closed','pending','under_review','reviewed','rejected','corrected'));
ALTER TABLE reports ALTER COLUMN state SET DEFAULT 'pending';
ALTER TABLE reports ADD COLUMN target_kind text CHECK (target_kind IN ('company','campaign')),
  ADD COLUMN target_label text CHECK (length(target_label) BETWEEN 1 AND 120),
  ADD COLUMN opportunity_url text CHECK (length(opportunity_url) <= 1500),
  ADD COLUMN category text CHECK (category IN ('payment_request','impersonation','personal_data_request','misleading_opportunity','other','campaign_correction')),
  ADD COLUMN evidence_excerpt text CHECK (length(evidence_excerpt) BETWEEN 1 AND 800),
  ADD COLUMN submitted_campaign_id uuid REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  ADD COLUMN published_campaign_id uuid REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  ADD COLUMN evidence_reviewed boolean NOT NULL DEFAULT false,
  ADD COLUMN operation_id uuid,
  ADD COLUMN operation_fingerprint text CHECK (length(operation_fingerprint)=64),
  ADD COLUMN duplicate_key text CHECK (length(duplicate_key)=64),
  ADD COLUMN consented_at timestamptz,
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD CONSTRAINT community_report_fields CHECK (operation_id IS NULL OR (
    consented_at IS NOT NULL AND operation_fingerprint IS NOT NULL AND duplicate_key IS NOT NULL AND
    target_kind IS NOT NULL AND target_label IS NOT NULL AND category IS NOT NULL AND
    private_summary IS NOT NULL AND length(private_summary) BETWEEN 12 AND 1500 AND
    state IN ('pending','under_review','reviewed','rejected','corrected'))),
  ADD CONSTRAINT community_report_review CHECK (NOT evidence_reviewed OR (evidence_excerpt IS NOT NULL AND state IN ('reviewed','corrected'))),
  ADD CONSTRAINT community_report_public CHECK (published_campaign_id IS NULL OR (operation_id IS NOT NULL AND category <> 'campaign_correction' AND state IN ('reviewed','corrected')));
CREATE UNIQUE INDEX community_report_id ON reports(id);
CREATE UNIQUE INDEX community_report_operations ON reports(owner_id,operation_id) WHERE operation_id IS NOT NULL;
CREATE UNIQUE INDEX community_report_duplicates ON reports(owner_id,duplicate_key) WHERE operation_id IS NOT NULL;
CREATE INDEX community_report_owner_time ON reports(owner_id,created_at DESC,id DESC) WHERE operation_id IS NOT NULL;
CREATE INDEX community_report_queue ON reports(state,id) WHERE operation_id IS NOT NULL;
CREATE INDEX community_report_public_slice ON reports(created_at,published_campaign_id) WHERE published_campaign_id IS NOT NULL;

CREATE TABLE community_report_events (
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  state text NOT NULL CHECK (state IN ('pending','under_review','reviewed','rejected','corrected')),
  action text NOT NULL CHECK (action IN ('submit','moderate','correction','appeal')),
  note text CHECK (length(note) <= 1000),
  published_campaign_id uuid REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  evidence_reviewed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id,version)
);

CREATE TABLE report_challenges (
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  version integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('appeal','correction')),
  resolved_at timestamptz,
  PRIMARY KEY(report_id,version),
  FOREIGN KEY(report_id,version) REFERENCES community_report_events(report_id,version) ON DELETE CASCADE
);
CREATE UNIQUE INDEX report_open_challenge ON report_challenges(report_id) WHERE resolved_at IS NULL;

-- One locked row assigns commit-ordered revisions. The outbox contains no personal data.
CREATE TABLE public_aggregate_cursor (
  singleton boolean PRIMARY KEY CHECK (singleton),
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991)
);
INSERT INTO public_aggregate_cursor VALUES (true,0);
CREATE TABLE public_aggregate_outbox (
  revision bigint PRIMARY KEY,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
