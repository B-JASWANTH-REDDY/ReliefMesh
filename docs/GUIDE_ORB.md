# ReliefMesh Guide Orb — Offline, Page-Aware Interactive UI Controller

## Overview

The **ReliefMesh Guide Orb** is an offline, deterministic, page-aware interactive guidance controller built directly into the ReliefMesh AI emergency response platform. It assists Incident Commanders, Dispatchers, Logistics Officers, and Field Responders in locating and understanding every feature across all 13 functional areas without any external network calls, LLMs, or Gemini API requests.

---

## Architecture

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Element Registry** | `src/services/guideRegistry.ts` | Tracks `GuideTarget` definitions, resolves live DOM bounds via `[data-guide-id]`, filters mounted & visible targets, and serves contextual quick actions. |
| **Route & Feature Catalog** | `src/services/guideRouteMap.ts` | Defines `APP_ROUTE_MAP` (`/`, `/inventory`, `/orders`) and seeds all 25+ interactive controls spanning all 13 functional areas with cursor styles, aliases, and cross-page prerequisites. |
| **Offline Matching Engine** | `src/services/guideMatcher.ts` | Zero-network intent matcher supporting canonical phrase aliases, exact/prefix matching, tokenized keyword scoring, domain synonym expansion, Levenshtein edit distance, and character-bigram Dice similarity. |
| **Floating Orb & 3D Cursor UI** | `src/components/ReliefMeshGuideOrb.tsx` | Draggable ~52px translucent dark indigo glass sphere with cyan-to-violet rim, expressive twin glowing silver-white pill eyes, left/right panel docking, sculpted 3D matte-obsidian delta cursor, 4×3 task cursor icon matrix, highlight ring, and safety guard badge. |

---

## Orb States & Facial Expressions

### Lifecycle States
- **`Idle`**: Floats discreetly docked to the right or left side of the panel (user-toggleable via drag or the **Dock Left / Dock Right** button).
- **`Listening`**: Opens the compact command panel with search input, functional area filter chips, and page-contextual quick actions.
- **`Searching`**: Runs the deterministic offline matcher locally (~220ms scan feedback).
- **`Guiding`**: Glides smoothly toward the matched element (or its route/modal prerequisite trigger first), shifting the orb's eyes toward the movement vector.
- **`Highlighting`**: Surrounds the target element with an animated outline ring (indigo/sky for safe actions, amber for safety-guarded actions), click ripple, and sculpted 3D cursor + task-specific cursor badge.
- **`Completed`**: Displays the concise feature explanation, cursor task badge, and optional **Human Confirmation Required** safety notice.
- **`Cancelled`**: Pressing `Escape` or closing the card cleanly cancels flight and returns the orb to its floating home position.

### Twin Pill-Eye Expressions
- **`idle`**: Signature twin vertical glowing silver-white pill eyes.
- **`listening`**: Heightened attentive pill eyes.
- **`searching`**: Scanning bounce glow.
- **`guiding`**: Directional gaze tracking `(dx, dy)` toward the target control.
- **`happy`**: Luminous curved arcs upon arriving at safe navigation targets.
- **`guarded`**: Focused silver-amber glow when highlighting irreversible/safety-gated actions.
- **`confused`**: Asymmetric tilt when no control matches the query.

---

## Custom 3D Cursor & Task-Specific Icon Matrix

The Guide Orb pairs the sculpted **3D Matte-Obsidian Delta Pointer** with four task-specific action cursor variants:

1. **`delta-burst`** — Navigation & primary safe clicks (e.g., `Live Map`, `Inventory`, `Orders`, `Find Nearest Safe Camp`).
2. **`delta-ripple`** — Inspection & map filter layers (e.g., `Global Disaster Mesh`, `Relief Camps Carousel`, `3D Terrain Toggle`, `Weather Telemetry`).
3. **`arrow-burst`** — Opening modals, drawers, & sub-tabs (e.g., `Alerts Drawer`, `Driver Console`, `Operations Hub`, `Evacuation Waypoints`, `Workspace Settings`).
4. **`arrow-ripple`** — Safety-guarded read-only controls requiring explicit human authorization (e.g., `Quick Dispatch`, `Warehouse Stock Adjustment`, `Relief Request Form`, `Delivery Verification Controls`).

---

## Cross-Page & Modal Navigation Flow

When a user searches for an element that lives on another route or inside a closed drawer/modal (for example, asking *"create a relief request"* while on the Live Map `/` view):
1. The Guide Orb identifies the prerequisite (`ROUTE: /inventory via nav-inventory`).
2. It glides to and highlights the `Inventory` navigation tab (`Step 1/2`), triggers safe route navigation, and polls for `[data-guide-id="inventory-order-form"]` to mount.
3. Once mounted, it glides directly to the target form (`Step 2/2`), surrounds it with the amber safety highlight ring, and displays the explanation card.

---

## Safety & Permissions Invariants

The ReliefMesh Guide Orb is strictly **non-destructive** and enforces `GUARDED_READ_ONLY` policies:
- It **never** independently approves dispatch proposals (`APPROVE`).
- It **never** deducts or modifies warehouse inventory stock (`+` / `-` / `Take Offline`).
- It **never** submits emergency relief requests, triggers SOS broadcasts, verifies proof-of-delivery handshakes, deletes operational records, or modifies RBAC roles.
- For all sensitive controls, it guides the operator to the exact element, attaches the `arrow-ripple` cursor badge, and displays a **Human Confirmation Required** safety notice.
