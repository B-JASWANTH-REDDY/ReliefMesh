# Changelog

All notable changes to **ReliefMesh AI** are documented in this file.

## [2.4.0] — 2026-12-10

### Added
- **Official ReliefMesh Mountain Branding:** Integrated official rounded double-peak ReliefMesh Mountain Logo across `index.html` favicon, Apple touch icon, PWA manifest icons, `public/branding/`, and top navigation header monogram.
- **Real Connected Global Mode & Live Device GPS:** Added `src/hooks/useLiveGps.ts` (`navigator.geolocation.watchPosition`) and `src/services/realRegionMapper.ts` to map real OpenStreetMap Overpass shelters, community centres, and hospitals anywhere worldwide with zero demo leakage.
- **Unified Minimalist Liquid Frosted Glass UI:** Standardised `rm-liquid-surface`, `rm-liquid-header`, `rm-liquid-footer`, `rm-liquid-card`, and `rm-liquid-input` across the Command Center, Field Driver Mobile Preview, Incident SOS Drawer, Operations Intelligence Hub, Evidence Drawer, Facility Detail Drawer, Inventory Panel, and Orders Table.
- **Bounded Memory Caching Across All API Proxies:** Upgraded `/api/weather`, `/api/facilities`, `/api/regions`, and `/api/alerts` to use `BoundedTtlCache` with multi-provider automatic failover (Open-Meteo → MET Norway, Overpass → Nominatim POI, GDACS → NASA EONET + USGS).
- **Vercel Serverless Health Parity:** Added `api/health.ts` and full end-to-end 4-agent SSE pipeline integration tests (`72` passing tests across `12` suites).
- **Complete Engineering Documentation Suite:** Added 35-section `README.md`, 11 technical specifications in `/docs`, and GitHub Actions CI/CD workflows.
