-- Explicit publication is separate from the company named by a campaign.
CREATE TABLE company_profiles (
  company_id uuid PRIMARY KEY REFERENCES company_identities(id) ON DELETE RESTRICT,
  public_name text NOT NULL,
  canonical_name text NOT NULL UNIQUE,
  domain text UNIQUE,
  careers_url text,
  aliases text[] NOT NULL DEFAULT '{}',
  version integer NOT NULL CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaign_research (
  campaign_id uuid PRIMARY KEY REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  aliases text[] NOT NULL DEFAULT '{}',
  version integer NOT NULL CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE research_sources (
  id uuid PRIMARY KEY,
  company_id uuid REFERENCES company_profiles(company_id) ON DELETE RESTRICT,
  campaign_id uuid REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('registry','careers','advisory','community')),
  url text,
  observed_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','reviewed','inaccessible','withdrawn')),
  claim text NOT NULL CHECK (claim IN ('reference','official_domain','observed_recruiter_domain')),
  domain text,
  report_id uuid REFERENCES reports(id) ON DELETE CASCADE,
  review_note text NOT NULL,
  provenance text NOT NULL CHECK (provenance IN ('manual_url_review','moderated_community')),
  reviewed_at timestamptz,
  version integer NOT NULL CHECK (version > 0),
  CHECK (num_nonnulls(company_id,campaign_id)=1),
  CHECK ((category='community' AND report_id IS NOT NULL AND campaign_id IS NOT NULL AND url IS NULL AND provenance='moderated_community' AND claim='reference') OR
         (category<>'community' AND report_id IS NULL AND url IS NOT NULL AND provenance='manual_url_review')),
  CHECK ((claim='reference' AND domain IS NULL) OR (claim<>'reference' AND domain IS NOT NULL AND status='reviewed'))
);
CREATE INDEX research_sources_company ON research_sources(company_id,observed_at DESC);
CREATE INDEX research_sources_campaign ON research_sources(campaign_id,observed_at DESC);
CREATE UNIQUE INDEX research_source_report ON research_sources(campaign_id,report_id) WHERE report_id IS NOT NULL;

CREATE TABLE research_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid REFERENCES company_profiles(company_id) ON DELETE RESTRICT,
  campaign_id uuid REFERENCES public_campaign_catalog(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('company_response','correction')),
  body text NOT NULL CHECK (length(body) BETWEEN 12 AND 1500),
  consented_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  note text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE(owner_id,operation_id),
  CHECK (num_nonnulls(company_id,campaign_id)=1)
);
CREATE INDEX research_feedback_queue ON research_feedback(status,id);
CREATE INDEX research_feedback_owner ON research_feedback(owner_id,consented_at DESC);

-- Private ledger. Public reads never use these historical payloads.
CREATE TABLE research_versions (
  kind text NOT NULL CHECK (kind IN ('company','campaign','source','feedback')),
  entity_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  record jsonb NOT NULL,
  PRIMARY KEY(kind,entity_id,version)
);
