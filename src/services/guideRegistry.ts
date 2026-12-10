export type GuideElementType =
  | 'button'
  | 'tab'
  | 'filter'
  | 'form'
  | 'navigation'
  | 'panel'
  | 'safety_guarded';

export type GuideInteractionPolicy =
  | 'SAFE_NAVIGATE'
  | 'SAFE_OPEN_MODAL'
  | 'SAFE_FILTER'
  | 'GUARDED_READ_ONLY';

/**
 * Matches the 4 columns x 3 rows cursor icon matrix from the reference sheet:
 * - delta-burst: Delta/boomerang pointer with 4 click burst rays (navigation / safe click)
 * - delta-ripple: Delta/boomerang pointer with dual concentric target rings (highlight / inspect)
 * - arrow-burst: Classic stem arrow pointer with 4 click burst rays (open modal / tab / drawer)
 * - arrow-ripple: Classic stem arrow pointer with dual concentric target rings (safety-guarded / read-only)
 */
export type GuideCursorVariant =
  | 'delta-burst'
  | 'delta-ripple'
  | 'arrow-burst'
  | 'arrow-ripple';

export type GuideCursorStyleTone = 'outline' | 'slate' | 'solid';

export type OrbFacialExpression =
  | 'idle'
  | 'listening'
  | 'searching'
  | 'guiding'
  | 'happy'
  | 'guarded'
  | 'confused';

export type GuideFunctionalArea =
  | 'Explore'
  | 'Disaster Alerts'
  | 'Incident Management'
  | 'Relief Camps'
  | 'Warehouse Inventory'
  | 'Supplier Management'
  | 'Fleet Tracking'
  | 'Route Planning'
  | 'Relief Requests'
  | 'Dispatch Coordination'
  | 'Delivery Verification'
  | 'Analytics and Reports'
  | 'Settings';

export type GuideNavigationPrereq =
  | { type: 'NONE' }
  | { type: 'ROUTE'; route: '/' | '/inventory' | '/orders'; viaGuideId: string }
  | {
      type: 'MODAL';
      modal:
        | 'incidents'
        | 'driver_preview'
        | 'register_asset'
        | 'evacuation_waypoints'
        | 'evidence'
        | 'ops_hub'
        | 'pin_camp'
        | 'header_region'
        | 'header_weather'
        | 'header_settings';
      opsHubTab?:
        | 'frontier'
        | 'fairshare'
        | 'whatif'
        | 'impact'
        | 'field_sync'
        | 'standards'
        | 'network';
      viaGuideId: string;
    }
  | {
      type: 'BOTTOM_DOCK_TAB';
      route: '/';
      dockTab: 'agents' | 'fleet';
      viaGuideId: string;
    };

export interface GuideTarget {
  /** Unique deterministic identifier matching `data-guide-id` in the DOM */
  id: string;
  /** Human-readable title displayed in the Guide Orb card */
  title: string;
  /** Concise operational explanation shown when highlighted */
  description: string;
  /** Functional domain area across the 13 ReliefMesh AI modules */
  area: GuideFunctionalArea;
  /** Search keywords, domain terms, and synonyms */
  keywords: string[];
  /** Predefined user intent phrases / aliases */
  aliases: string[];
  /** Application route where this target lives ('/' | '/inventory' | '/orders' | '*') */
  route: '/' | '/inventory' | '/orders' | '*';
  /** UI control classification */
  elementType: GuideElementType;
  /** Safety & execution policy */
  interactionPolicy: GuideInteractionPolicy;
  /** Task-matched cursor icon variant from the reference sheet */
  cursorVariant: GuideCursorVariant;
  /** Fill style from the 3-row cursor sheet */
  cursorTone: GuideCursorStyleTone;
  /** Prerequisite navigation step if target is on another route or inside a closed modal */
  prereq: GuideNavigationPrereq;
  /** Optional safety warning message for GUARDED_READ_ONLY targets */
  safetyNotice?: string;
}

export interface ActiveGuideTarget extends GuideTarget {
  element: HTMLElement | null;
  rect: DOMRect | null;
  isMountedAndVisible: boolean;
}

type RegistryListener = () => void;

export class GuideRegistryService {
  private catalog = new Map<string, GuideTarget>();
  private customRegistered = new Map<string, GuideTarget>();
  private listeners = new Set<RegistryListener>();

  constructor(initialCatalog: GuideTarget[] = []) {
    for (const target of initialCatalog) {
      this.catalog.set(target.id, target);
    }
  }

  public seedCatalog(targets: GuideTarget[]): void {
    for (const target of targets) {
      this.catalog.set(target.id, target);
    }
    this.notify();
  }

  public register(target: GuideTarget): () => void {
    this.catalog.set(target.id, target);
    this.customRegistered.set(target.id, target);
    this.notify();
    return () => {
      this.unregister(target.id);
    };
  }

  public unregister(id: string): void {
    this.customRegistered.delete(id);
    this.notify();
  }

  public subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Returns all known targets across the entire ReliefMesh AI application
   * (including targets on other routes or inside unmounted drawers/modals).
   */
  public getAllKnownTargets(): GuideTarget[] {
    return Array.from(this.catalog.values());
  }

  public getTargetById(id: string): GuideTarget | undefined {
    return this.catalog.get(id);
  }

  /**
   * Inspects the live DOM for `[data-guide-id="<id>"]` and verifies that the
   * element is currently mounted and has visible dimensions.
   */
  public findVisibleElement(id: string): { element: HTMLElement; rect: DOMRect } | null {
    if (typeof document === 'undefined') return null;
    const nodes = document.querySelectorAll<HTMLElement>(`[data-guide-id="${id}"]`);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const rect = el.getBoundingClientRect();
      const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
      const isHidden =
        style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0');
      if (!isHidden && rect.width > 2 && rect.height > 2) {
        return { element: el, rect };
      }
    }
    return null;
  }

  /**
   * Returns only targets that are currently mounted and visible on the active screen.
   */
  public getActiveTargets(currentRoute?: string): ActiveGuideTarget[] {
    const all = this.getAllKnownTargets();
    const results: ActiveGuideTarget[] = [];

    for (const target of all) {
      if (currentRoute && target.route !== '*' && target.route !== currentRoute) {
        const domMatch = this.findVisibleElement(target.id);
        if (!domMatch) continue;
      }
      const found = this.findVisibleElement(target.id);
      if (found) {
        results.push({
          ...target,
          element: found.element,
          rect: found.rect,
          isMountedAndVisible: true,
        });
      }
    }

    return results;
  }

  /**
   * Returns contextual quick-action suggestions prioritized for the active route.
   */
  public getContextualSuggestions(currentRoute: string, limit = 6): GuideTarget[] {
    const activeIds = new Set(this.getActiveTargets(currentRoute).map((t) => t.id));
    const all = this.getAllKnownTargets();

    const onPage = all.filter(
      (t) => activeIds.has(t.id) || t.route === currentRoute || t.route === '*'
    );
    const offPage = all.filter(
      (t) => !activeIds.has(t.id) && t.route !== currentRoute && t.route !== '*'
    );

    return [...onPage, ...offPage].slice(0, limit);
  }
}

export const guideRegistry = new GuideRegistryService();
