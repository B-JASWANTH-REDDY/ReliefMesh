# ReliefMesh AI — Four-Agent AI Workflow (`AI_AGENT_WORKFLOW.md`)

## 1. Design Principles

ReliefMesh AI implements **4 specialised sequential agents** coordinated by `executeDeterministicOrchestration()` (`src/agents/orchestrator.ts`) and streamed over Server-Sent Events (`POST /api/coordinate`).

- **Strict 4-Agent Boundary:** The system consists of exactly four agents:
  1. `01` **Hazard Monitor Agent** (`HAZARD`)
  2. `02` **Inventory & Supplier Agent** (`INVENTORY`)
  3. `03` **Route Optimization Agent** (`ROUTE`)
  4. `04` **Dispatch Coordinator Agent** (`COORDINATOR`)
- **Independent Safety Governor:** The **Safety Governor** (`src/services/decisionSafetyGuard.ts`) is deterministic verification infrastructure, not a 5th AI agent.
- **Server-Side Gemini Enrichment:** Server-side `@google/genai` (`gemini-4-hydrogen` by default) enriches the human-readable summaries after deterministic calculation and is validated via Zod (`GeminiEnhancementSchema`).

---

## 2. Agent Specifications

### Agent 01 — Hazard Monitor Agent (`src/agents/hazardAgent.ts`)
- **Responsibility:** Evaluates active flood zones, bridge collapses, power outages, road obstructions, and live meteorological risk to determine corridor closures and isolated warehouses.
- **Inputs:** `SimulationState`, `IncidentType`, active `SupplyTruck`, target `ReliefCamp`, and live regional hazard/weather context.
- **Outputs (`HazardAgentResult`):**
  - `severity`: `'CRITICAL' | 'HIGH' | 'MODERATE'`
  - `activeHazardNames`: List of intersecting or regional hazards
  - `blockedRoads`: Road corridor IDs closed by hazards
  - `isolatedWarehouses`: Warehouse IDs rendered offline or unreachable
  - `output`: Structured headline, decision, summary, highlights, and key-value metrics
- **Safety Constraints:** Never marks an active hazard as clear without operator verification; flags offline hubs so Agent 02 cannot allocate from them.

### Agent 02 — Inventory & Supplier Agent (`src/agents/inventoryAgent.ts`)
- **Responsibility:** Selects the optimal online warehouse capable of fulfilling the required cargo (`medicalKits`, `drinkingWaterL`, `foodPacks`, `powerGenerators`) using reservation-aware stock allocation (`src/services/stockAllocator.ts`).
- **Inputs:** `SimulationState`, `IncidentType`, `requiredCargo: SupplyStock`, `destinationCamp: ReliefCamp`, `isolatedWarehouses: string[]`.
- **Outputs (`InventoryAgentResult`):**
  - `selectedWarehouse`: Chosen `Warehouse | null`
  - `allocatedCargo`: Confirmed `SupplyStock`
  - `allocation`: Detailed scoring breakdown and fallback hubs
- **Safety Constraints:** Always subtracts `reservedStock` from total inventory (`unreserved = total - reserved`) and respects the warehouse safety buffer ratio. If no online warehouse holds sufficient unreserved stock, returns `selectedWarehouse: null` and transitions to `NEEDS_HUMAN_ACTION`.

### Agent 03 — Route Optimization Agent (`src/agents/routingAgent.ts`)
- **Responsibility:** Computes the shortest zero-hazard driving path from the selected warehouse to the destination relief camp.
- **Inputs:** `SimulationState`, `originWarehouse: Warehouse | null`, `destinationCamp: ReliefCamp`, `truckSpeedKmh: number` (or live OSRM road geometry in Real Connected Mode).
- **Outputs (`RoutingAgentResult`):**
  - `safeRoute`: Waypoints, road corridor IDs, distance (km), ETA (minutes), and status (`SAFE_ROUTE` or `NO_SAFE_ROUTE`)
  - `originalDistanceKm`, `alternativeDistanceKm`, `distanceDeltaKm`, `timeSavedMinutes`
- **Safety Constraints:** Rejects any route segment that intersects an active hazard polygon (`polylineIntersectsPolygon`). If all paths are obstructed, returns `NO_SAFE_ROUTE`.

### Agent 04 — Dispatch Coordinator Agent (`src/agents/coordinatorAgent.ts`)
- **Responsibility:** Consolidates findings from Agents 01–03 into an explainable `DispatchProposal` with a 6-part decision breakdown (`ExplainableDecision`).
- **Inputs:** `HazardAgentResult`, `InventoryAgentResult`, `RoutingAgentResult`, target `SupplyTruck`, and `ReliefCamp`.
- **Outputs (`CoordinatorAgentResult`):**
  - `proposal`: `DispatchProposal | null` with status `PENDING_APPROVAL`
  - `explainable`: `{ whyWarehouse, whyTruck, whyRoute, hazardAvoided, supplyFulfilled, tradeOffSelected }`
- **Safety Constraints:** Never auto-executes a dispatch. If Agent 02 found no stock or Agent 03 found `NO_SAFE_ROUTE`, holds dispatch (`proposal: null`) and escalates to human command.

---

## 3. Server-Side Gemini Integration & Failure Handling (`api/coordinate.ts`)

```ts
const GeminiEnhancementSchema = z.object({
  hazardSummary: z.string().min(5).max(320),
  inventorySummary: z.string().min(5).max(320),
  routingSummary: z.string().min(5).max(320),
  coordinatorJustification: z.string().min(10).max(360),
});
```

- **Timeout & Retry Guard:** Wrapped in a 10,000ms `withTimeout()` guard with at most 1 retry for transient network errors (no retry on `403` or `429`).
- **Graceful Fallback:** If `GEMINI_API_KEY` is unconfigured, rate-limited (`429`), or times out, the SSE stream emits a transparent `fallback_notice` event and continues streaming the verified deterministic agent summaries with zero crash or data loss.
