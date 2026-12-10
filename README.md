<img width="2172" height="724" alt="ReliefMesh Mountain Logo" src="https://github.com/user-attachments/assets/43af546b-4c33-454e-99fe-bbffb9f131c8" />
# ReliefMesh AI

**Intelligent coordination. Safer deliveries. Faster relief.**

ReliefMesh AI is a full-stack Emergency Response & Supply Chain Coordination Platform built for managing essential supply deliveries during floods and natural disasters across the **Vijayawada / Krishna River corridor**. Four specialized AI agents collaborate sequentially — paired with deterministic Dijkstra safety routing, reservation-aware inventory allocation, and mandatory Human-in-the-Loop approval.

> **Simulation Notice:** All warehouses, relief camps, delivery vehicles, routes, and incident events are explicitly labeled `SIMULATED` for emergency logistics evaluation. Live weather conditions are fetched from Open-Meteo (with graceful fallback to `WEATHER DATA UNAVAILABLE` when offline).

---

## System Architecture

```mermaid
flowchart LR
  UI["React + Vite Minimalist UI\n(Leaflet / Low-BW SVG, TanStack Query, React Router)"]
  API["Serverless API Routes (/api/*)\nVercel & Express Parity"]
  A1["01 Hazard Monitor Agent\n(Polygon & Road Closures)"]
  A2["02 Inventory & Supplier Agent\n(Reservation-Aware Allocator)"]
  A3["03 Route Optimization Agent\n(Dijkstra Zero-Hazard Solver)"]
  A4["04 Dispatch Coordinator Agent\n(6-Part Explainable Proposal)"]
  LLM["Gemini API (Server-Side)\nOptional Narrative Enrichment"]
  HITL["Human-in-the-Loop Gate\nApprove / Controlled Override / Cancel"]
  STORE["State Store & Audit Log\n(Local Persistent JSON / Supabase PostgreSQL RLS)"]
  WX["Open-Meteo Live Weather API\n(4.5s Timeout + 5m Cache)"]

  UI <-->|SSE Stream & REST| API
  API --> A1 --> A2 --> A3 --> A4
  A4 -.->|1 Validated Call / Event| LLM
  A4 --> HITL --> STORE
  API --> WX
```

---

## Key Capabilities

- **4-Agent Sequential Pipeline:** Trigger `Flash Flood`, `Warehouse Power Outage`, `Bridge Collapse`, or a multi-supply `Emergency Relief Order` and stream all 4 agent steps live via Server-Sent Events (SSE).
- **Mandatory Zero-Hazard Routing:** Deterministic Dijkstra shortest-path solver over a 14-node, 22-corridor Vijayawada road graph guarantees zero intersection with active flood or bridge-closure polygons and returns `NO_SAFE_ROUTE` when all paths are blocked.
- **Human-in-the-Loop & Controlled Safe Override:** Every dispatch requires explicit operator approval (`DISPATCHER` or `ADMIN`; `VIEWER` is enforced read-only). Controlled overrides allow selecting an alternate online warehouse or vehicle while server-side re-verifying stock and route safety.
- **Minimalist Editorial Command UI:** Flat dark Swiss-cartographic theme (`#090D11` / `#10161B` / `#29343D`), English / Hindi / Telugu language switcher, Low-Bandwidth zero-tile SVG vector map mode, WCAG High-Contrast mode, and `prefers-reduced-motion` support.

---

## Security & Resilience Safeguards

1. **Zero Client-Side Secret Exposure:** `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are read exclusively inside server-side `/api/*` handlers.
2. **Strict Schema Validation:** Every API request body and Gemini JSON output is validated with **Zod** before mutating state.
3. **XSS-Safe Mapping:** All Leaflet markers and popups are built with safe DOM APIs (`document.createElement`, `textContent`, `createElementNS`) with zero `dangerouslySetInnerHTML` or `innerHTML`.
4. **RBAC, Rate Limiting & Idempotency:** Sliding-window API rate limits, server-enforced `VIEWER` read-only rejection (`403`), and idempotency-key duplicate approval protection (`409`).
5. **Zero-Crash Offline Demo Mode:** Runs end-to-end without API keys; live Gemini errors or free-tier quota limits (`429`) automatically fall back with an explicit banner.

---

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

### Automated Verification

```bash
npm test          # Vitest unit & integration suite
npm run typecheck # TypeScript strict verification
npm run build     # Production Vite bundle
```

---

## Supabase Database Setup (Optional Production Persistence)

Apply the PostgreSQL schema (10 tables, Row Level Security policies, and atomic `approve_relief_order` PL/pgSQL RPC) and Vijayawada seed data:

```bash
psql "$DATABASE_URL" -f supabase/migrations/001_initial_schema.sql
psql "$DATABASE_URL" -f supabase/seed.sql
```

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env` (or Vercel Environment Variables). When omitted, ReliefMesh AI seamlessly uses local JSON persistence.

---

## Vercel Deployment

The repository includes `vercel.json` and Vercel-compatible serverless handlers in `/api/*`:

1. Push the repository to GitHub and import into Vercel.
2. Set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) in Vercel Project Environment Variables.
3. Deploy — Vercel serves the Vite SPA from `dist/` and executes `/api/*` as Node.js serverless functions.

---

## Attributions

- Basemap tiles: © OpenStreetMap contributors, © CARTO Dark Matter
- Live meteorological data: Open-Meteo Forecast API (free, non-commercial weather API)
