-- ReliefMesh AI — Simulated Vijayawada / Krishna River Regional Seed Data
-- Run after 001_initial_schema.sql. All seeded records are explicitly flagged is_simulated = TRUE.

INSERT INTO public.warehouses (id, code, name, region, node_id, lat, lng, status, is_simulated)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'WH-NORTH', 'North Logistics Hub', 'Nunna · NH-16 North', 'N-NUNNA', 16.576, 80.672, 'ONLINE', TRUE),
  ('11111111-1111-4111-8111-111111111102', 'WH-CENTRAL', 'Central Medical Depot', 'Benz Circle · Vijayawada', 'N-BENZ', 16.498, 80.654, 'ONLINE', TRUE),
  ('11111111-1111-4111-8111-111111111103', 'WH-EAST', 'East Relief Reserve', 'Gannavaram · NH-16 East', 'N-GANNAVARAM', 16.534, 80.742, 'ONLINE', TRUE),
  ('11111111-1111-4111-8111-111111111104', 'WH-SOUTH', 'South Food Bank', 'Mangalagiri · South Bank', 'N-MANGALAGIRI', 16.438, 80.588, 'LOW_STOCK', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.stock_levels (warehouse_id, supply_key, quantity, reserved_quantity, capacity)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'medicalKits', 380, 40, 500),
  ('11111111-1111-4111-8111-111111111101', 'drinkingWaterL', 20400, 2000, 25000),
  ('11111111-1111-4111-8111-111111111101', 'foodPacks', 3200, 300, 4000),
  ('11111111-1111-4111-8111-111111111101', 'powerGenerators', 22, 2, 30),

  ('11111111-1111-4111-8111-111111111102', 'medicalKits', 640, 120, 800),
  ('11111111-1111-4111-8111-111111111102', 'drinkingWaterL', 12200, 1800, 16000),
  ('11111111-1111-4111-8111-111111111102', 'foodPacks', 1850, 250, 2600),
  ('11111111-1111-4111-8111-111111111102', 'powerGenerators', 16, 3, 24),

  ('11111111-1111-4111-8111-111111111103', 'medicalKits', 510, 30, 600),
  ('11111111-1111-4111-8111-111111111103', 'drinkingWaterL', 19200, 1200, 22000),
  ('11111111-1111-4111-8111-111111111103', 'foodPacks', 2950, 200, 3500),
  ('11111111-1111-4111-8111-111111111103', 'powerGenerators', 23, 1, 28),

  ('11111111-1111-4111-8111-111111111104', 'medicalKits', 62, 10, 300),
  ('11111111-1111-4111-8111-111111111104', 'drinkingWaterL', 15800, 1000, 20000),
  ('11111111-1111-4111-8111-111111111104', 'foodPacks', 4300, 350, 5000),
  ('11111111-1111-4111-8111-111111111104', 'powerGenerators', 3, 0, 18)
ON CONFLICT (warehouse_id, supply_key) DO NOTHING;

INSERT INTO public.relief_camps (code, name, sector, node_id, lat, lng, population, priority, required_cargo, delivered_cargo, unmet_demand, is_simulated)
VALUES
  (
    'CAMP-PRAKASAM',
    'Prakasam Barrage Evacuation Camp',
    'Krishna North Bank · Zone A',
    'N-PRAKASAM',
    16.506, 80.606, 1480, 'CRITICAL',
    '{"medicalKits":220,"drinkingWaterL":6000,"foodPacks":1200,"powerGenerators":10}'::jsonb,
    '{"medicalKits":80,"drinkingWaterL":1800,"foodPacks":350,"powerGenerators":2}'::jsonb,
    '{"medicalKits":140,"drinkingWaterL":4200,"foodPacks":850,"powerGenerators":8}'::jsonb,
    TRUE
  ),
  (
    'CAMP-BHAVANI',
    'Bhavanipuram Flood Shelter',
    'West Canal Corridor · Zone B',
    'N-BHAVANIPURAM',
    16.529, 80.584, 980, 'HIGH',
    '{"medicalKits":140,"drinkingWaterL":4200,"foodPacks":800,"powerGenerators":7}'::jsonb,
    '{"medicalKits":50,"drinkingWaterL":1400,"foodPacks":280,"powerGenerators":2}'::jsonb,
    '{"medicalKits":90,"drinkingWaterL":2800,"foodPacks":520,"powerGenerators":5}'::jsonb,
    TRUE
  ),
  (
    'CAMP-KANURU',
    'Kanuru Community Relief Camp',
    'East Urban Fringe · Zone C',
    'N-KANURU',
    16.493, 80.696, 720, 'MODERATE',
    '{"medicalKits":90,"drinkingWaterL":2800,"foodPacks":600,"powerGenerators":5}'::jsonb,
    '{"medicalKits":40,"drinkingWaterL":1000,"foodPacks":210,"powerGenerators":2}'::jsonb,
    '{"medicalKits":50,"drinkingWaterL":1800,"foodPacks":390,"powerGenerators":3}'::jsonb,
    TRUE
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.hazards (code, name, hazard_type, severity, active, center_lat, center_lng, polygon, affected_road_ids, affected_corridor, description, water_depth_ft, source)
VALUES
  (
    'HAZ-ADVISORY-00',
    'Krishna Island Low-Water Watch (Inactive)',
    'FLOOD',
    'MODERATE',
    FALSE,
    16.471, 80.652,
    '[[16.478,80.642],[16.478,80.662],[16.464,80.660],[16.465,80.641]]'::jsonb,
    '{}',
    'Krishna River Sandbar (No active road closure)',
    'Inactive baseline watch zone for hydrological reference.',
    1.2,
    'SIMULATED'
  )
ON CONFLICT (code) DO NOTHING;
