-- ReliefMesh AI — World-Class Product Differentiation Addendum
-- Production PostgreSQL / Supabase Migration: 18 Trust, Safety, FairShare, Delivery Proof,
-- Offline Sync, Decision Replay & Multi-Organisation Network tables with Tenant-Aware RLS.

-- ============================================================================
-- 1. ORGANISATIONS & MEMBERSHIPS (RBAC + TENANT ISOLATION)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_code TEXT NOT NULL UNIQUE,
  org_type TEXT NOT NULL CHECK (
    org_type IN (
      'GOVERNMENT_EMERGENCY_DEPT',
      'NGO',
      'WAREHOUSE',
      'HOSPITAL',
      'SUPPLIER',
      'RELIEF_CAMP',
      'LOGISTICS_OPERATOR'
    )
  ),
  region TEXT NOT NULL,
  verified_partner BOOLEAN NOT NULL DEFAULT FALSE,
  can_share_geo_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.organisation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id TEXT NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN (
      'PLATFORM_ADMIN',
      'ORGANISATION_ADMIN',
      'DISPATCHER',
      'FIELD_OFFICER',
      'SUPPLIER',
      'VIEWER'
    )
  ),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organisation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organisation_members(user_id, active);

-- ============================================================================
-- 2. DATA TRUST & PROVENANCE ENGINE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.data_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  organisation TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (
    source_type IN (
      'OFFICIAL_SOURCE',
      'PARTNER_REPORTED',
      'FIELD_REPORTED',
      'SENSOR_REPORTED',
      'OPERATOR_VERIFIED',
      'DERIVED',
      'SIMULATED',
      'UNKNOWN'
    )
  ),
  freshness_policy_minutes INTEGER NOT NULL CHECK (freshness_policy_minutes > 0),
  is_live_feed BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.evidence_records (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES public.data_sources(id),
  organisation_id TEXT REFERENCES public.organisations(id),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (
    source_type IN (
      'OFFICIAL_SOURCE',
      'PARTNER_REPORTED',
      'FIELD_REPORTED',
      'SENSOR_REPORTED',
      'OPERATOR_VERIFIED',
      'DERIVED',
      'SIMULATED',
      'UNKNOWN'
    )
  ),
  verification_status TEXT NOT NULL CHECK (
    verification_status IN (
      'UNVERIFIED',
      'CORROBORATED',
      'VERIFIED',
      'STALE',
      'REJECTED',
      'EXPIRED'
    )
  ),
  data_quality TEXT NOT NULL CHECK (data_quality IN ('HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT')),
  observed_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  geographic_accuracy_meters INTEGER CHECK (geographic_accuracy_meters IS NULL OR geographic_accuracy_meters > 0),
  evidence_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_evidence_status_expires ON public.evidence_records(verification_status, expires_at);

-- ============================================================================
-- 3. FIELD REPORTS & CORROBORATION WORKFLOW
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.operational_reports (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  organisation_id TEXT NOT NULL REFERENCES public.organisations(id),
  category TEXT NOT NULL CHECK (
    category IN (
      'DAMAGED_ROAD',
      'RISING_WATER',
      'BLOCKED_BRIDGE',
      'WAREHOUSE_OUTAGE',
      'SUPPLY_SHORTAGE',
      'SHELTER_OVERCROWDING',
      'VEHICLE_BREAKDOWN'
    )
  ),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  location_accuracy_meters INTEGER NOT NULL CHECK (location_accuracy_meters > 0),
  reporter_ref TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'FIELD_REPORTED',
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (
    verification_status IN ('UNVERIFIED', 'CORROBORATED', 'VERIFIED', 'STALE', 'REJECTED', 'EXPIRED')
  ),
  duplicate_of_report_id TEXT REFERENCES public.operational_reports(id),
  corroboration_count INTEGER NOT NULL DEFAULT 1 CHECK (corroboration_count >= 0),
  observed_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_org_status ON public.operational_reports(organisation_id, verification_status);

CREATE TABLE IF NOT EXISTS public.report_verifications (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES public.operational_reports(id) ON DELETE CASCADE,
  actor_ref TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('CORROBORATED', 'VERIFIED', 'REJECTED')),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 4. SAFETY GOVERNOR EVALUATIONS & FAIRSHARE ALLOCATION
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.decision_evaluations (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  organisation_id TEXT REFERENCES public.organisations(id),
  verdict TEXT NOT NULL CHECK (
    verdict IN ('PASS', 'PASS_WITH_WARNINGS', 'REQUIRES_FIELD_CONFIRMATION', 'BLOCKED')
  ),
  route_safety_classification TEXT NOT NULL CHECK (
    route_safety_classification IN (
      'GEOMETRICALLY_CLEAR',
      'AUTHORITATIVELY_VALIDATED',
      'AWAITING_FIELD_CONFIRMATION',
      'NO_SAFE_ROUTE'
    )
  ),
  allow_approval BOOLEAN NOT NULL,
  allow_ordinary_override BOOLEAN NOT NULL DEFAULT FALSE,
  checks JSONB NOT NULL,
  blocking_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  rule_version TEXT NOT NULL,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.allocation_policies (
  id TEXT PRIMARY KEY,
  organisation_id TEXT REFERENCES public.organisations(id),
  name TEXT NOT NULL,
  critical_minimum_coverage_pct INTEGER NOT NULL CHECK (critical_minimum_coverage_pct BETWEEN 0 AND 100),
  regional_reserve_ratio_pct INTEGER NOT NULL CHECK (regional_reserve_ratio_pct BETWEEN 0 AND 50),
  max_single_camp_concentration_pct INTEGER NOT NULL CHECK (max_single_camp_concentration_pct BETWEEN 25 AND 100),
  anti_starvation_wait_threshold_mins INTEGER NOT NULL CHECK (anti_starvation_wait_threshold_mins >= 15),
  allow_partial_allocation BOOLEAN NOT NULL DEFAULT TRUE,
  weights JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.allocation_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id TEXT NOT NULL REFERENCES public.allocation_policies(id),
  organisation_id TEXT REFERENCES public.organisations(id),
  region_coverage_pct INTEGER NOT NULL,
  camps_breakdown JSONB NOT NULL,
  regional_reserve_stock JSONB NOT NULL,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. COUNTERFACTUAL WHAT-IF SCENARIO RUNS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.scenario_runs (
  id TEXT PRIMARY KEY,
  organisation_id TEXT REFERENCES public.organisations(id),
  scenario_id TEXT NOT NULL,
  scenario_title TEXT NOT NULL,
  deterministic_seed INTEGER NOT NULL,
  mutated_live_state BOOLEAN NOT NULL DEFAULT FALSE CHECK (mutated_live_state = FALSE),
  recommendation_rationale TEXT NOT NULL,
  timeline JSONB NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scenario_alternatives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_run_id TEXT NOT NULL REFERENCES public.scenario_runs(id) ON DELETE CASCADE,
  plan_label TEXT NOT NULL CHECK (plan_label IN ('CURRENT PLAN', 'ALTERNATIVE PLAN A', 'ALTERNATIVE PLAN B')),
  origin_warehouse_id TEXT NOT NULL,
  destination_camp_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL,
  eta_minutes INTEGER NOT NULL,
  camp_demand_coverage_pct INTEGER NOT NULL,
  safety_verdict TEXT NOT NULL,
  recommended BOOLEAN NOT NULL DEFAULT FALSE,
  details JSONB NOT NULL
);

-- ============================================================================
-- 6. LAST-MILE DELIVERY PROOF & MULTI-ORG RESOURCES / RESERVATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_checkpoints (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  organisation_id TEXT REFERENCES public.organisations(id),
  stage TEXT NOT NULL CHECK (
    stage IN (
      'ORDER_CREATED', 'APPROVED', 'STOCK_RESERVED', 'PICKED_UP',
      'IN_TRANSIT', 'CHECKPOINT_REACHED', 'PARTIALLY_DELIVERED',
      'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'
    )
  ),
  location_label TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  recorded_by TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_checkpoints_order ON public.delivery_checkpoints(order_id, created_at);

CREATE TABLE IF NOT EXISTS public.delivery_confirmations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  organisation_id TEXT REFERENCES public.organisations(id),
  delivering_vehicle_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  confirmed_cargo JSONB NOT NULL,
  confirmation_method TEXT NOT NULL CHECK (confirmation_method IN ('QR_SCAN', 'OTP_CODE', 'OPERATOR_VERIFIED')),
  authorized_operator_ref TEXT NOT NULL,
  verification_result TEXT NOT NULL CHECK (
    verification_result IN ('VERIFIED', 'PARTIAL_VERIFIED', 'FAILED_INVALID_OTP', 'DELIVERY_FAILED')
  ),
  failure_reason TEXT,
  reassessment_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.resource_offers (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  organisation_id TEXT NOT NULL REFERENCES public.organisations(id),
  warehouse_id TEXT NOT NULL,
  cargo JSONB NOT NULL,
  transport_vehicle_capacity INTEGER NOT NULL DEFAULT 1 CHECK (transport_vehicle_capacity >= 0),
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'PLEDGED', 'DISPATCHED')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.inventory_reservations (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  organisation_id TEXT NOT NULL REFERENCES public.organisations(id),
  cargo JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RESERVED', 'COMMITTED', 'RELEASED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. OFFLINE SYNC EVENTS, DECISION REPLAYS & OPERATOR FEEDBACK
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sync_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  organisation_id TEXT REFERENCES public.organisations(id),
  mutation_type TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('APPLIED', 'DUPLICATE_IGNORED', 'CONFLICT', 'REJECTED')),
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_events_key ON public.sync_events(idempotency_key);

CREATE TABLE IF NOT EXISTS public.decision_replays (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  proposal_id TEXT,
  order_id TEXT,
  organisation_id TEXT REFERENCES public.organisations(id),
  trigger_event TEXT NOT NULL,
  input_snapshot_ref TEXT NOT NULL,
  evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  agent_versions JSONB NOT NULL,
  prompt_config_version TEXT NOT NULL,
  deterministic_rule_version TEXT NOT NULL,
  ai_provider_model TEXT NOT NULL,
  execution_mode TEXT NOT NULL,
  coordination_duration_ms INTEGER NOT NULL,
  agent_outputs JSONB NOT NULL,
  safety_evaluation JSONB,
  human_changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  final_decision TEXT NOT NULL CHECK (final_decision IN ('PENDING', 'APPROVED', 'OVERRIDDEN', 'CANCELLED')),
  execution_result TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.operator_feedback (
  id TEXT PRIMARY KEY,
  replay_id TEXT NOT NULL REFERENCES public.decision_replays(id) ON DELETE CASCADE,
  order_id TEXT,
  organisation_id TEXT NOT NULL REFERENCES public.organisations(id),
  category TEXT NOT NULL CHECK (
    category IN (
      'HELPFUL_DECISION',
      'INCORRECT_EVIDENCE',
      'BAD_ALLOCATION',
      'UNSAFE_ROUTE_PROPOSAL',
      'MISSING_DATA',
      'INCORRECT_PREDICTION',
      'OTHER_ISSUE'
    )
  ),
  note TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  used_for_auto_training BOOLEAN NOT NULL DEFAULT FALSE CHECK (used_for_auto_training = FALSE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 8. TENANT-AWARE ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organisation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocation_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scenario_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scenario_alternatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_replays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_feedback ENABLE ROW LEVEL SECURITY;

-- Helper expression: member belongs to row's organisation or holds PLATFORM_ADMIN
CREATE OR REPLACE FUNCTION public.is_org_member(target_org TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organisation_members m
    WHERE m.user_id = auth.uid()
      AND m.active = TRUE
      AND (m.organisation_id = target_org OR m.role = 'PLATFORM_ADMIN')
  );
$$;

CREATE POLICY org_member_read_reports ON public.operational_reports
  FOR SELECT USING (public.is_org_member(organisation_id));

CREATE POLICY org_member_insert_reports ON public.operational_reports
  FOR INSERT WITH CHECK (public.is_org_member(organisation_id));

CREATE POLICY org_member_read_reservations ON public.inventory_reservations
  FOR SELECT USING (public.is_org_member(organisation_id));

CREATE POLICY org_member_read_replays ON public.decision_replays
  FOR SELECT USING (organisation_id IS NULL OR public.is_org_member(organisation_id));

CREATE POLICY org_member_read_feedback ON public.operator_feedback
  FOR SELECT USING (public.is_org_member(organisation_id));

CREATE POLICY org_member_insert_feedback ON public.operator_feedback
  FOR INSERT WITH CHECK (public.is_org_member(organisation_id));

CREATE POLICY partner_read_offers ON public.resource_offers
  FOR SELECT USING (TRUE);

CREATE POLICY org_manage_own_offers ON public.resource_offers
  FOR INSERT WITH CHECK (public.is_org_member(organisation_id));
