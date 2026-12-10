-- ReliefMesh AI — PostgreSQL / Supabase Schema Migration (001_initial_schema.sql)
-- Production relational schema with Row Level Security (RLS), role-based access control,
-- auditability, and atomic inventory-deducting dispatch approval RPC.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Operator Profiles (linked to Supabase Auth users)
CREATE TABLE IF NOT EXISTS public.operator_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'VIEWER' CHECK (role IN ('VIEWER', 'DISPATCHER', 'ADMIN')),
  region TEXT NOT NULL DEFAULT 'Vijayawada Corridor',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Regional Warehouses & Suppliers
CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  node_id TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  status TEXT NOT NULL DEFAULT 'ONLINE' CHECK (status IN ('ONLINE', 'OFFLINE', 'LOW_STOCK')),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Warehouse Stock Levels (normalized per supply type with reservation tracking)
CREATE TABLE IF NOT EXISTS public.stock_levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  supply_key TEXT NOT NULL CHECK (supply_key IN ('medicalKits', 'drinkingWaterL', 'foodPacks', 'powerGenerators')),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity),
  capacity INTEGER NOT NULL DEFAULT 100 CHECK (capacity > 0),
  low_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 0.25,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (warehouse_id, supply_key)
);

-- 4. Affected Relief Camps / Shelters
CREATE TABLE IF NOT EXISTS public.relief_camps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  sector TEXT NOT NULL,
  node_id TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  population INTEGER NOT NULL CHECK (population >= 0),
  priority TEXT NOT NULL DEFAULT 'HIGH' CHECK (priority IN ('CRITICAL', 'HIGH', 'MODERATE')),
  required_cargo JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivered_cargo JSONB NOT NULL DEFAULT '{}'::jsonb,
  unmet_demand JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Road Network Graph Segments
CREATE TABLE IF NOT EXISTS public.road_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  from_node TEXT NOT NULL,
  to_node TEXT NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL CHECK (distance_km > 0),
  waypoints JSONB NOT NULL,
  is_bridge BOOLEAN NOT NULL DEFAULT FALSE,
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Delivery Fleet Trucks
CREATE TABLE IF NOT EXISTS public.trucks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  registration_label TEXT NOT NULL,
  callsign TEXT NOT NULL,
  origin_warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  destination_camp_id UUID REFERENCES public.relief_camps(id) ON DELETE SET NULL,
  current_node_id TEXT NOT NULL,
  current_lat DOUBLE PRECISION NOT NULL,
  current_lng DOUBLE PRECISION NOT NULL,
  cargo JSONB NOT NULL DEFAULT '{}'::jsonb,
  route_waypoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  route_road_ids TEXT[] NOT NULL DEFAULT '{}',
  eta_minutes INTEGER NOT NULL DEFAULT 0 CHECK (eta_minutes >= 0),
  speed_kmh INTEGER NOT NULL DEFAULT 38 CHECK (speed_kmh >= 0),
  status TEXT NOT NULL DEFAULT 'EN_ROUTE' CHECK (status IN ('EN_ROUTE', 'BLOCKED', 'REROUTED', 'DELIVERED')),
  progress DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Active & Historical Weather / Infrastructure Hazards
CREATE TABLE IF NOT EXISTS public.hazards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  hazard_type TEXT NOT NULL CHECK (hazard_type IN ('FLOOD', 'BRIDGE_COLLAPSE', 'OUTAGE')),
  severity TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'SEVERE', 'HIGH', 'MODERATE')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  center_lat DOUBLE PRECISION NOT NULL,
  center_lng DOUBLE PRECISION NOT NULL,
  polygon JSONB NOT NULL,
  affected_road_ids TEXT[] NOT NULL DEFAULT '{}',
  affected_corridor TEXT NOT NULL,
  description TEXT NOT NULL,
  water_depth_ft DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (source IN ('SIMULATED', 'OPEN_METEO')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Relief Orders (Idempotent, Auditable, Human-in-the-Loop)
CREATE TABLE IF NOT EXISTS public.relief_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  incident_type TEXT NOT NULL CHECK (incident_type IN ('FLASH_FLOOD', 'WAREHOUSE_OUTAGE', 'BRIDGE_COLLAPSE', 'MANUAL_DISPATCH')),
  origin_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  destination_camp_id UUID NOT NULL REFERENCES public.relief_camps(id),
  truck_id UUID NOT NULL REFERENCES public.trucks(id),
  cargo JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (
    status IN ('PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'REROUTED', 'DELIVERED', 'OVERRIDDEN', 'CANCELLED')
  ),
  eta_minutes INTEGER NOT NULL DEFAULT 0,
  route_distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  distance_delta_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  corridor_name TEXT NOT NULL,
  justification TEXT NOT NULL,
  explainable JSONB,
  approver_id UUID REFERENCES public.operator_profiles(id) ON DELETE SET NULL,
  approver_label TEXT,
  override_note TEXT,
  model_used TEXT NOT NULL DEFAULT 'deterministic',
  execution_mode TEXT NOT NULL DEFAULT 'DEMO_MODE' CHECK (execution_mode IN ('LIVE_AI', 'DEMO_MODE', 'FALLBACK_DEMO')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ
);

-- 9. 4-Agent Orchestration Event Stream
CREATE TABLE IF NOT EXISTS public.agent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id TEXT NOT NULL,
  order_id UUID REFERENCES public.relief_orders(id) ON DELETE SET NULL,
  agent_role TEXT NOT NULL CHECK (agent_role IN ('HAZARD', 'INVENTORY', 'ROUTE', 'COORDINATOR')),
  agent_number TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('WAITING', 'ANALYSING', 'COMPLETED', 'NEEDS_HUMAN_ACTION')),
  input_summary TEXT NOT NULL,
  headline TEXT NOT NULL,
  decision TEXT NOT NULL,
  summary TEXT NOT NULL,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  metrics JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_used TEXT NOT NULL DEFAULT 'deterministic',
  execution_mode TEXT NOT NULL DEFAULT 'DEMO_MODE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Immutable Operator & System Audit Log
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.relief_orders(id) ON DELETE SET NULL,
  order_code TEXT NOT NULL,
  actor_id UUID REFERENCES public.operator_profiles(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('VIEWER', 'DISPATCHER', 'ADMIN')),
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast operational queries
CREATE INDEX IF NOT EXISTS idx_stock_levels_warehouse ON public.stock_levels (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_hazards_active ON public.hazards (active, severity);
CREATE INDEX IF NOT EXISTS idx_relief_orders_status_created ON public.relief_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_events_incident ON public.agent_events (incident_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_order_created ON public.audit_logs (order_code, created_at DESC);

-- Helper: Current authenticated operator role
CREATE OR REPLACE FUNCTION public.current_operator_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.operator_profiles WHERE id = auth.uid()),
    'VIEWER'
  );
$$;

-- Enable Row Level Security on every operational table
ALTER TABLE public.operator_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relief_camps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.road_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trucks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hazards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relief_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Read policies (authenticated operators)
CREATE POLICY "read_warehouses" ON public.warehouses FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_stock_levels" ON public.stock_levels FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_relief_camps" ON public.relief_camps FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_road_segments" ON public.road_segments FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_trucks" ON public.trucks FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_hazards" ON public.hazards FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_relief_orders" ON public.relief_orders FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_agent_events" ON public.agent_events FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "read_own_profile" ON public.operator_profiles FOR SELECT TO authenticated USING (id = auth.uid() OR public.current_operator_role() = 'ADMIN');

-- Write policies (DISPATCHER & ADMIN only; VIEWER is strictly read-only)
CREATE POLICY "dispatch_modify_warehouses" ON public.warehouses
  FOR UPDATE TO authenticated
  USING (public.current_operator_role() IN ('DISPATCHER', 'ADMIN'));

CREATE POLICY "dispatch_modify_stock" ON public.stock_levels
  FOR UPDATE TO authenticated
  USING (public.current_operator_role() IN ('DISPATCHER', 'ADMIN'));

CREATE POLICY "dispatch_manage_orders" ON public.relief_orders
  FOR ALL TO authenticated
  USING (public.current_operator_role() IN ('DISPATCHER', 'ADMIN'))
  WITH CHECK (public.current_operator_role() IN ('DISPATCHER', 'ADMIN'));

CREATE POLICY "dispatch_write_audit" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.current_operator_role() IN ('DISPATCHER', 'ADMIN'));

-- Atomic Dispatch Approval RPC: prevents double-approval and negative stock via row-level locks
CREATE OR REPLACE FUNCTION public.approve_relief_order(
  p_order_id UUID,
  p_idempotency_key TEXT,
  p_approver_label TEXT,
  p_decision TEXT DEFAULT 'APPROVED',
  p_override_note TEXT DEFAULT NULL
)
RETURNS public.relief_orders
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order public.relief_orders;
  v_key TEXT;
  v_req INTEGER;
  v_avail INTEGER;
BEGIN
  IF p_decision NOT IN ('APPROVED', 'OVERRIDDEN', 'CANCELLED') THEN
    RAISE EXCEPTION 'Invalid decision status: %', p_decision;
  END IF;

  SELECT * INTO v_order
  FROM public.relief_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relief order % not found', p_order_id;
  END IF;

  IF v_order.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Order % already resolved with status %', v_order.order_code, v_order.status;
  END IF;

  IF p_decision IN ('APPROVED', 'OVERRIDDEN') THEN
    FOR v_key IN SELECT unnest(ARRAY['medicalKits', 'drinkingWaterL', 'foodPacks', 'powerGenerators']) LOOP
      v_req := COALESCE((v_order.cargo ->> v_key)::INTEGER, 0);
      IF v_req > 0 THEN
        SELECT (quantity - reserved_quantity) INTO v_avail
        FROM public.stock_levels
        WHERE warehouse_id = v_order.origin_warehouse_id AND supply_key = v_key
        FOR UPDATE;

        IF v_avail IS NULL OR v_avail < v_req THEN
          RAISE EXCEPTION 'Insufficient unreserved % at warehouse (available %, requested %)', v_key, COALESCE(v_avail, 0), v_req;
        END IF;

        UPDATE public.stock_levels
        SET quantity = quantity - v_req, updated_at = NOW()
        WHERE warehouse_id = v_order.origin_warehouse_id AND supply_key = v_key;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.relief_orders
  SET
    status = CASE WHEN p_decision = 'APPROVED' THEN 'REROUTED' ELSE p_decision END,
    idempotency_key = COALESCE(p_idempotency_key, idempotency_key),
    approver_label = p_approver_label,
    override_note = p_override_note,
    approved_at = CASE WHEN p_decision <> 'CANCELLED' THEN NOW() ELSE approved_at END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, order_code, actor_label, actor_role, action, details)
  VALUES (
    v_order.id,
    v_order.order_code,
    p_approver_label,
    'DISPATCHER',
    'ORDER_' || p_decision,
    COALESCE(p_override_note, 'Atomic dispatch approval verified and stock deducted.')
  );

  RETURN v_order;
END;
$$;
