# ReliefMesh AI — Operator & Field Driver User Guide (`USER_GUIDE.md`)

## 1. Command Center Overview

The ReliefMesh AI Command Center is divided into three primary operational zones:

1. **Top Command Bar (`KpiHeader`):**
   - **Brand & Mode Toggle:** Switch between **Live Cloud** (Real Connected Mode with live OSM/OSRM/Firestore) and **Exercise Sim** (Controlled Vijayawada stress-test scenarios).
   - **Global Region Selector & Live GPS:** Search any city worldwide (Nominatim) or click **GPS** to lock onto live browser geolocation (`watchPosition`).
   - **Operational KPIs:** Real-time tabular readouts for Supplies Delivered, Reroutes, Time Saved, and Threat Level.
   - **Workspace Navigation:** Open **Inventory**, **Orders**, **Ops Hub**, **Driver App**, **Evidence**, **SOS**, or **+ Asset**.
2. **Interactive Geospatial Canvas (`CommandMap`):**
   - Inspect live warehouses (`[W]`), relief camps (`[C]`), response trucks (`[T]`), discovered OpenStreetMap hospitals/shelters (`[H]`/`[S]`), active hazard polygons, and your live device GPS marker (`[GPS]`).
   - Use the **Left Map Dock (`MapControlsDock`)** to toggle map layers, switch to **Low-BW SVG** zero-tile mode, or enable **WCAG High-Contrast** mode.
3. **Bottom Agent Telemetry & Approval Dock (`BottomDock`):**
   - Watch all 4 AI agents (`01 Hazard`, `02 Inventory`, `03 Route`, `04 Coordinator`) stream live decisions.
   - Review the **6-Part Explainable Proposal** and **Safety Governor Verdict**, then click **Approve Dispatch**, **Safe Override**, or **Reject**.

---

## 2. Field Driver Mobile App & Live SOS (`DriverPreviewModal`)

1. Click **Driver App** in the top bar (or open the app on a mobile device).
2. Sign in with Google to activate real-time Cloud Firestore telemetry.
3. Click **Use Device GPS** to capture your live latitude, longitude, and accuracy radius.
4. Select an incident classification (`Road Blocked`, `Flood Water Rising`, `Vehicle Breakdown`, `Medical Emergency`) and enter a field observation note.
5. Click **Transmit Live SOS to Command**. The incident and hazard polygon synchronize immediately across all connected Command Center screens via Firestore `onSnapshot`.

---

## 3. Last-Mile Delivery Proof (`DeliveryProofDrawer`)

1. Open **Orders** from the top bar and click **Delivery Proof / QR** on any active `IN_TRANSIT` order.
2. At the destination relief camp, verify handover using the generated **SVG QR Matrix** or the **6-Digit Handover OTP** (`CONFIRM_FULL` or `CONFIRM_PARTIAL`), or report an en-route roadblock (`REPORT_FAILURE`) to automatically re-trigger rerouting.
