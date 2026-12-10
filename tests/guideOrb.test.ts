import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  GuideRegistryService,
  type GuideTarget,
} from '../src/services/guideRegistry.ts';
import {
  APP_ROUTE_MAP,
  RELIEF_MESH_GUIDE_CATALOG,
} from '../src/services/guideRouteMap.ts';
import {
  diceSimilarity,
  levenshteinDistance,
  matchGuideQuery,
} from '../src/services/guideMatcher.ts';

function createMockElement(visible: boolean) {
  return {
    getBoundingClientRect: () =>
      visible
        ? ({
            x: 100,
            y: 120,
            left: 100,
            top: 120,
            right: 240,
            bottom: 160,
            width: 140,
            height: 40,
            toJSON: () => ({}),
          } as DOMRect)
        : ({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            width: 0,
            height: 0,
            toJSON: () => ({}),
          } as DOMRect),
  } as unknown as HTMLElement;
}

describe('ReliefMesh Guide Orb — Offline Registry, Matching & Safety', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
    });
  });

  it('covers all 13 functional areas and maps every route in APP_ROUTE_MAP', () => {
    expect(APP_ROUTE_MAP['/'].navGuideId).toBe('nav-live-map');
    expect(APP_ROUTE_MAP['/inventory'].navGuideId).toBe('nav-inventory');
    expect(APP_ROUTE_MAP['/orders'].navGuideId).toBe('nav-orders');

    const areas = new Set(RELIEF_MESH_GUIDE_CATALOG.map((t) => t.area));
    const requiredAreas = [
      'Explore',
      'Disaster Alerts',
      'Incident Management',
      'Relief Camps',
      'Warehouse Inventory',
      'Supplier Management',
      'Fleet Tracking',
      'Route Planning',
      'Relief Requests',
      'Dispatch Coordination',
      'Delivery Verification',
      'Analytics and Reports',
      'Settings',
    ] as const;

    for (const area of requiredAreas) {
      expect(areas.has(area)).toBe(true);
    }

    // Ensure unique IDs across the entire catalog
    const ids = RELIEF_MESH_GUIDE_CATALOG.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('registers, dynamically mounts, and cleans up visible elements safely', () => {
    const registry = new GuideRegistryService(RELIEF_MESH_GUIDE_CATALOG);
    const mountedElements = new Map<string, HTMLElement>([
      ['nav-live-map', createMockElement(true)],
      ['nav-inventory', createMockElement(true)],
      ['global-disaster-dock', createMockElement(true)],
      ['inventory-order-form', createMockElement(false)], // hidden/unmounted rect=0
    ]);

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        querySelectorAll: (selector: string) => {
          const match = selector.match(/\[data-guide-id="([^"]+)"\]/);
          if (!match) return [];
          const el = mountedElements.get(match[1]);
          return el ? [el] : [];
        },
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        getComputedStyle: () => ({
          display: 'block',
          visibility: 'visible',
          opacity: '1',
        }),
      },
    });

    // Dynamic target registration & cleanup
    const customTarget: GuideTarget = {
      id: 'custom-temp-control',
      title: 'Temporary Emergency Beacon',
      description: 'Test dynamic element',
      area: 'Explore',
      keywords: ['beacon'],
      aliases: ['open beacon'],
      route: '/',
      elementType: 'button',
      interactionPolicy: 'SAFE_FILTER',
      cursorVariant: 'delta-burst',
      cursorTone: 'solid',
      prereq: { type: 'NONE' },
    };

    const dispose = registry.register(customTarget);
    mountedElements.set('custom-temp-control', createMockElement(true));

    const activeOnMap = registry.getActiveTargets('/');
    const activeIds = activeOnMap.map((t) => t.id);

    expect(activeIds).toContain('nav-live-map');
    expect(activeIds).toContain('global-disaster-dock');
    expect(activeIds).toContain('custom-temp-control');
    // Unmounted / zero-size inventory form is excluded from active targets on '/'
    expect(activeIds).not.toContain('inventory-order-form');

    // Simulate unmount + cleanup
    mountedElements.delete('custom-temp-control');
    dispose();
    const afterCleanupIds = registry.getActiveTargets('/').map((t) => t.id);
    expect(afterCleanupIds).not.toContain('custom-temp-control');
  });

  it('resolves canonical phrases, case-insensitive titles, and exact IDs deterministically offline', () => {
    const cases: Array<{ query: string; expectedId: string }> = [
      { query: 'show disaster alerts', expectedId: 'global-disaster-dock' },
      { query: 'Find Available Supplies', expectedId: 'nav-inventory' },
      { query: 'open relief camps', expectedId: 'bottom-dock-camps' },
      { query: 'track a vehicle', expectedId: 'bottom-dock-fleet-tab' },
      { query: 'show blocked routes', expectedId: 'evacuation-waypoints-button' },
      { query: 'create a relief request', expectedId: 'inventory-order-form' },
      { query: 'open delivery history', expectedId: 'nav-orders' },
      { query: 'open settings', expectedId: 'header-settings-button' },
      { query: 'open analytics and reports', expectedId: 'header-ops-hub-button' },
    ];

    for (const c of cases) {
      const res = matchGuideQuery(c.query, '/');
      expect(res.status).toBe('MATCHED');
      expect(res.bestMatch?.target.id).toBe(c.expectedId);
      expect(res.bestMatch?.score).toBeGreaterThanOrEqual(85);
    }
  });

  it('handles domain synonyms and fuzzy typos via Levenshtein & bigram matching', () => {
    expect(levenshteinDistance('inventory', 'inventry')).toBe(1);
    expect(diceSimilarity('disaster alerts', 'disastr alrts')).toBeGreaterThan(0.6);

    const typoInventory = matchGuideQuery('inventry', '/');
    expect(typoInventory.status).toBe('MATCHED');
    expect(typoInventory.bestMatch?.target.id).toBe('nav-inventory');

    const synonymVendors = matchGuideQuery('vendor supply chain', '/');
    expect(synonymVendors.status).toBe('MATCHED');
    expect(synonymVendors.bestMatch?.target.id).toBe('ops-hub-network-tab');

    const synonymQuakes = matchGuideQuery('seismic alerts', '/');
    expect(synonymQuakes.status).toBe('MATCHED');
    expect(synonymQuakes.bestMatch?.target.id).toBe('global-disaster-dock');
  });

  it('surfaces disambiguation candidates for ambiguous queries and NOT_FOUND for unmapped queries', () => {
    const customTargets: GuideTarget[] = [
      {
        id: 'test-camp-north',
        title: 'North Zone Dispatch Panel',
        description: 'Inspect north zone dispatch',
        area: 'Dispatch Coordination',
        keywords: ['zone', 'north'],
        aliases: [],
        route: '/',
        elementType: 'panel',
        interactionPolicy: 'SAFE_FILTER',
        cursorVariant: 'delta-ripple',
        cursorTone: 'slate',
        prereq: { type: 'NONE' },
      },
      {
        id: 'test-camp-south',
        title: 'South Zone Dispatch Panel',
        description: 'Inspect south zone dispatch',
        area: 'Dispatch Coordination',
        keywords: ['zone', 'south'],
        aliases: [],
        route: '/',
        elementType: 'panel',
        interactionPolicy: 'SAFE_FILTER',
        cursorVariant: 'delta-ripple',
        cursorTone: 'slate',
        prereq: { type: 'NONE' },
      },
    ];

    const ambiguousRes = matchGuideQuery('zone dispatch panel', '/', customTargets);
    expect(ambiguousRes.status).toBe('AMBIGUOUS');
    expect(ambiguousRes.candidates.length).toBe(2);

    const missingRes = matchGuideQuery('xyzzy quantum teleportation', '/');
    expect(missingRes.status).toBe('NOT_FOUND');
    expect(missingRes.bestMatch).toBeUndefined();
    expect(missingRes.suggestions.length).toBeGreaterThan(0);
    expect(missingRes.explanation).toContain('No control matched');
  });

  it('defines cross-page route & modal prerequisites for off-screen targets', () => {
    const routeTarget = RELIEF_MESH_GUIDE_CATALOG.find(
      (t) => t.id === 'inventory-order-form'
    );
    expect(routeTarget?.prereq).toEqual({
      type: 'ROUTE',
      route: '/inventory',
      viaGuideId: 'nav-inventory',
    });

    const modalTabTarget = RELIEF_MESH_GUIDE_CATALOG.find(
      (t) => t.id === 'ops-hub-network-tab'
    );
    expect(modalTabTarget?.prereq).toEqual({
      type: 'MODAL',
      modal: 'ops_hub',
      opsHubTab: 'network',
      viaGuideId: 'header-ops-hub-button',
    });

    const fleetTabTarget = RELIEF_MESH_GUIDE_CATALOG.find(
      (t) => t.id === 'bottom-dock-fleet-tab'
    );
    expect(fleetTabTarget?.prereq).toEqual({
      type: 'BOTTOM_DOCK_TAB',
      route: '/',
      dockTab: 'fleet',
      viaGuideId: 'bottom-dock-fleet-tab',
    });
  });

  it('enforces GUARDED_READ_ONLY safety policies & arrow-ripple cursors on sensitive actions', () => {
    const guardedIds = [
      'inventory-stock-controls',
      'inventory-order-form',
      'header-quick-dispatch-button',
      'orders-delivery-proof-table',
    ];

    for (const id of guardedIds) {
      const target = RELIEF_MESH_GUIDE_CATALOG.find((t) => t.id === id);
      expect(target).toBeDefined();
      expect(target?.interactionPolicy).toBe('GUARDED_READ_ONLY');
      expect(target?.elementType).toBe('safety_guarded');
      expect(target?.cursorVariant).toBe('arrow-ripple');
      expect(target?.safetyNotice).toBeTruthy();
    }
  });

  it('operates 100% offline with zero network fetch calls or LLM requests', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('Network call forbidden in offline Guide Orb engine');
    });
    Object.defineProperty(globalThis, 'fetch', {
      value: fetchSpy,
      configurable: true,
    });

    const sampleQueries = [
      'show disaster alerts',
      'find available supplies',
      'open relief camps',
      'track a vehicle',
      'show blocked routes',
      'create a relief request',
      'open delivery history',
      'unmatched phrase',
    ];

    for (const q of sampleQueries) {
      matchGuideQuery(q, '/');
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
