import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  GuideTarget,
  GuideCursorVariant,
  GuideCursorStyleTone,
  OrbFacialExpression,
  guideRegistry,
} from '../services/guideRegistry';
import {
  matchGuideQuery,
  GuideTargetMatch,
} from '../services/guideMatcher';
import { APP_ROUTE_MAP } from '../services/guideRouteMap';

export type OrbLifecycleState =
  | 'Idle'
  | 'Listening'
  | 'Searching'
  | 'Guiding'
  | 'Highlighting'
  | 'Completed'
  | 'Cancelled';

export interface ReliefMeshGuideOrbProps {
  currentRoute: '/' | '/inventory' | '/orders';
  onNavigateRoute: (route: '/' | '/inventory' | '/orders') => void;
  onOpenIncidentsDrawer: () => void;
  onOpenDriverPreview: () => void;
  onOpenRegisterAsset: () => void;
  onOpenEvacuationWaypoints: () => void;
  onOpenEvidenceDrawer: () => void;
  onOpenOpsHubTab: (
    tab:
      | 'frontier'
      | 'fairshare'
      | 'whatif'
      | 'impact'
      | 'field_sync'
      | 'standards'
      | 'network'
  ) => void;
  onSelectBottomDockTab?: (tab: 'agents' | 'fleet') => void;
}

/**
 * Renders the sculpted 3D matte-obsidian delta/boomerang cursor from reference image 2
 * (`/public/assets/aistudio/abdb5443d9e785db127a8701389997c3_ce7bf6bc.jpg`).
 */
export const Sculpted3DDeltaCursor: React.FC<{
  size?: number;
  angleDeg?: number;
  className?: string;
}> = ({ size = 34, angleDeg = 0, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`drop-shadow-[0_8px_16px_rgba(15,23,42,0.42)] transition-transform duration-300 ${className}`}
      style={{ transform: `rotate(${angleDeg}deg)` }}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="obsidian3dBody" cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="38%" stopColor="#1e293b" />
          <stop offset="78%" stopColor="#090d16" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
        <linearGradient id="obsidianRimHighlight" x1="10" y1="10" x2="54" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.65" />
          <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Sculpted rounded delta / boomerang body */}
      <path
        d="M11.5 15.2C10.2 11.4 13.8 7.8 17.6 9.0L54.2 20.6C58.3 21.9 58.6 27.6 54.6 29.3L36.8 36.7C35.1 37.4 33.8 38.7 33.1 40.4L25.7 58.2C24.0 62.2 18.3 61.9 17.0 57.8L11.5 15.2Z"
        fill="url(#obsidian3dBody)"
        stroke="#020617"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Top 3D specular bevel along the upper ridge */}
      <path
        d="M15.2 11.8L51.8 22.8C53.4 23.3 53.5 25.4 52.0 26.1L35.6 32.9C33.1 33.9 31.1 35.9 30.1 38.4L23.5 54.4"
        stroke="url(#obsidianRimHighlight)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Renders the 4x3 task-specific cursor action icon matrix from reference image 3
 * (`/public/assets/aistudio/image_d73a3a96.png`):
 * Columns:
 *  1. `delta-burst`  (Delta pointer + click burst rays)
 *  2. `delta-ripple` (Delta pointer + concentric target rings)
 *  3. `arrow-burst`  (Stem arrow pointer + click burst rays)
 *  4. `arrow-ripple` (Stem arrow pointer + concentric target rings)
 * Rows:
 *  1. `outline` (White fill, crisp black stroke)
 *  2. `slate`   (Soft slate-blue `#CBD5E1` fill, crisp black stroke)
 *  3. `solid`   (Solid black `#0F172A` fill)
 */
export const TaskCursorMatrixIcon: React.FC<{
  variant: GuideCursorVariant;
  tone?: GuideCursorStyleTone;
  size?: number;
  className?: string;
}> = ({ variant, tone = 'solid', size = 22, className = '' }) => {
  const fillColor =
    tone === 'solid' ? '#0f172a' : tone === 'slate' ? '#cbd5e1' : '#ffffff';
  const strokeColor = '#0f172a';

  const isDelta = variant === 'delta-burst' || variant === 'delta-ripple';
  const isBurst = variant === 'delta-burst' || variant === 'arrow-burst';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {isBurst ? (
        /* 4 Click Burst Rays around top-left tip */
        <g stroke={strokeColor} strokeWidth="2.1" strokeLinecap="round">
          <line x1="11" y1="4.2" x2="11" y2="7.2" />
          <line x1="5.8" y1="6.2" x2="8.1" y2="8.3" />
          <line x1="4.2" y1="11.5" x2="7.2" y2="11.5" />
          <line x1="15.8" y1="6.0" x2="13.9" y2="8.2" />
        </g>
      ) : (
        /* Concentric Target Ripple Rings around top-left tip */
        <g stroke={strokeColor} strokeWidth="2.0" strokeLinecap="round" fill="none">
          <path d="M9.2 16.8A6.2 6.2 0 1 1 16.8 9.2" />
          <path d="M6.2 19.2A9.8 9.8 0 1 1 19.2 6.2" />
        </g>
      )}

      {isDelta ? (
        /* Rounded Delta / Boomerang Pointer */
        <path
          d="M11.2 11.4C10.8 10.1 12.1 8.8 13.4 9.3L26.2 14.1C27.6 14.6 27.6 16.6 26.2 17.2L19.6 19.9C19.0 20.1 18.6 20.6 18.3 21.2L15.6 27.8C15.0 29.2 13.0 29.2 12.5 27.8L11.2 11.4Z"
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      ) : (
        /* Classic Stemmed Arrow Pointer */
        <path
          d="M11.2 10.8C10.9 9.6 12.1 8.6 13.2 9.1L25.4 14.4C26.7 14.9 26.5 16.8 25.1 17.1L20.8 18.2L24.2 22.1C24.9 22.9 24.8 24.1 24.0 24.8L22.3 26.2C21.5 26.9 20.3 26.8 19.6 26.0L16.3 22.1L14.2 26.1C13.5 27.3 11.7 26.9 11.5 25.6L11.2 10.8Z"
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
};

export const ReliefMeshGuideOrb: React.FC<ReliefMeshGuideOrbProps> = ({
  currentRoute,
  onNavigateRoute,
  onOpenIncidentsDrawer,
  onOpenDriverPreview,
  onOpenRegisterAsset,
  onOpenEvacuationWaypoints,
  onOpenEvidenceDrawer,
  onOpenOpsHubTab,
  onSelectBottomDockTab,
}) => {
  // Dock side: 'right' or 'left' of the panel, plus free draggable coordinates
  const [dockSide, setDockSide] = useState<'right' | 'left'>('right');
  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    return { x: vw - 76, y: Math.max(120, vh - 250) };
  });

  // When guiding, the orb temporarily glides to target coordinates
  const [flightPos, setFlightPos] = useState<{ x: number; y: number } | null>(null);
  const [eyeVector, setEyeVector] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [orbState, setOrbState] = useState<OrbLifecycleState>('Idle');
  const [expression, setExpression] = useState<OrbFacialExpression>('idle');

  // Search query & matching state
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [disambiguationList, setDisambiguationList] = useState<GuideTargetMatch[]>([]);
  const [notFoundExplanation, setNotFoundExplanation] = useState<string | null>(null);

  // Active highlighted target & bounding rect
  const [activeTarget, setActiveTarget] = useState<GuideTarget | null>(null);
  const [highlightRect, setHighlightRect] = useState<DOMRect | null>(null);
  const [stepStatusText, setStepStatusText] = useState<string | null>(null);
  const [showClickRipple, setShowClickRipple] = useState(false);

  // Dragging refs
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const navigationTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Contextual suggestions for current route
  const contextualSuggestions = useMemo(() => {
    const all = guideRegistry.getAllKnownTargets();
    if (activeCategory !== 'ALL') {
      return all.filter((t) => t.area === activeCategory).slice(0, 8);
    }
    return guideRegistry.getContextualSuggestions(currentRoute, 8);
  }, [currentRoute, activeCategory, orbState]);

  const clearTimers = useCallback(() => {
    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current);
      navigationTimerRef.current = null;
    }
  }, []);

  // Snap to left or right edge helper
  const snapToSide = useCallback((side: 'left' | 'right') => {
    setDockSide(side);
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    setOrbPos((prev) => ({
      x: side === 'left' ? 22 : vw - 74,
      y: Math.min(Math.max(96, prev.y), (typeof window !== 'undefined' ? window.innerHeight : 800) - 120),
    }));
    setEyeVector({ dx: side === 'left' ? -3 : 3, dy: 0 });
    window.setTimeout(() => setEyeVector({ dx: 0, dy: 0 }), 450);
  }, []);

  // Cancel and return to floating home position
  const handleCancelGuide = useCallback(() => {
    clearTimers();
    setFlightPos(null);
    setHighlightRect(null);
    setActiveTarget(null);
    setStepStatusText(null);
    setDisambiguationList([]);
    setNotFoundExplanation(null);
    setShowClickRipple(false);
    setOrbState('Cancelled');
    setExpression('idle');
    setEyeVector({ dx: 0, dy: 0 });
    navigationTimerRef.current = window.setTimeout(() => {
      setOrbState('Idle');
    }, 320);
  }, [clearTimers]);

  // Listen for Escape key to cancel active guidance
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && orbState !== 'Idle') {
        e.stopPropagation();
        handleCancelGuide();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [orbState, handleCancelGuide]);

  // Recalculate highlighted element bounding box on window resize & scroll
  useEffect(() => {
    if (!activeTarget || (orbState !== 'Highlighting' && orbState !== 'Completed')) {
      return;
    }

    const updateRect = () => {
      const found = guideRegistry.findVisibleElement(activeTarget.id);
      if (found) {
        setHighlightRect(found.rect);
        const targetOrbX = Math.min(
          window.innerWidth - 68,
          Math.max(16, found.rect.right + 12)
        );
        const targetOrbY = Math.min(
          window.innerHeight - 68,
          Math.max(16, found.rect.top - 10)
        );
        setFlightPos({ x: targetOrbX, y: targetOrbY });
      }
    };

    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [activeTarget, orbState]);

  // Execute safe prerequisite navigation (route switch or modal open)
  const executeSafePrereq = useCallback(
    (target: GuideTarget) => {
      const p = target.prereq;
      if (p.type === 'ROUTE') {
        if (currentRoute !== p.route) {
          onNavigateRoute(p.route);
        }
      } else if (p.type === 'BOTTOM_DOCK_TAB') {
        if (currentRoute !== '/') {
          onNavigateRoute('/');
        }
        if (onSelectBottomDockTab) {
          onSelectBottomDockTab(p.dockTab);
        }
      } else if (p.type === 'MODAL') {
        switch (p.modal) {
          case 'incidents':
            onOpenIncidentsDrawer();
            break;
          case 'driver_preview':
            onOpenDriverPreview();
            break;
          case 'register_asset':
            onOpenRegisterAsset();
            break;
          case 'evacuation_waypoints':
            onOpenEvacuationWaypoints();
            break;
          case 'evidence':
            onOpenEvidenceDrawer();
            break;
          case 'ops_hub':
            onOpenOpsHubTab(p.opsHubTab ?? 'frontier');
            break;
          default:
            break;
        }
      }
    },
    [
      currentRoute,
      onNavigateRoute,
      onSelectBottomDockTab,
      onOpenIncidentsDrawer,
      onOpenDriverPreview,
      onOpenRegisterAsset,
      onOpenEvacuationWaypoints,
      onOpenEvidenceDrawer,
      onOpenOpsHubTab,
    ]
  );

  // Core multi-step guidance controller: glides to prerequisite if needed, then to final target
  const guideToTarget = useCallback(
    (target: GuideTarget) => {
      clearTimers();
      setActiveTarget(target);
      setDisambiguationList([]);
      setNotFoundExplanation(null);
      setOrbState('Guiding');
      setExpression('guiding');

      const currentPos = flightPos ?? orbPos;

      const finishHighlightOnElement = (rect: DOMRect, el: HTMLElement) => {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
        const refreshedRect = el.getBoundingClientRect();
        const destX = Math.min(
          window.innerWidth - 68,
          Math.max(16, refreshedRect.right + 10)
        );
        const destY = Math.min(
          window.innerHeight - 68,
          Math.max(16, refreshedRect.top - 8)
        );
        const angleX = Math.max(-4, Math.min(4, (refreshedRect.left - destX) / 25));
        const angleY = Math.max(-4, Math.min(4, (refreshedRect.top - destY) / 25));
        setEyeVector({ dx: angleX, dy: angleY });
        setFlightPos({ x: destX, y: destY });
        setHighlightRect(refreshedRect);
        setShowClickRipple(true);
        setOrbState('Highlighting');

        navigationTimerRef.current = window.setTimeout(() => {
          setShowClickRipple(false);
          setOrbState('Completed');
          setStepStatusText(null);
          setExpression(
            target.interactionPolicy === 'GUARDED_READ_ONLY' ? 'guarded' : 'happy'
          );
        }, 520);
      };

      // Check if target is already visible on the current page
      const immediateFound = guideRegistry.findVisibleElement(target.id);
      const needsPrereqAction =
        (target.prereq.type === 'ROUTE' && currentRoute !== target.prereq.route) ||
        (target.prereq.type === 'MODAL' && target.id !== target.prereq.viaGuideId && !immediateFound) ||
        (target.prereq.type === 'BOTTOM_DOCK_TAB' && currentRoute !== '/');

      if (immediateFound && !needsPrereqAction) {
        const dx = Math.max(-5, Math.min(5, (immediateFound.rect.left - currentPos.x) / 60));
        const dy = Math.max(-5, Math.min(5, (immediateFound.rect.top - currentPos.y) / 60));
        setEyeVector({ dx, dy });
        setStepStatusText(`Gliding to ${target.title}...`);
        finishHighlightOnElement(immediateFound.rect, immediateFound.element);
        return;
      }

      // Cross-page or modal prerequisite sequence
      const viaId =
        target.prereq.type !== 'NONE' ? target.prereq.viaGuideId : target.id;
      const viaElement = guideRegistry.findVisibleElement(viaId);

      if (viaElement) {
        const routeLabel =
          target.prereq.type === 'ROUTE'
            ? APP_ROUTE_MAP[target.prereq.route].name
            : target.title;
        setStepStatusText(`Step 1/2 · Opening ${routeLabel}...`);
        setFlightPos({
          x: Math.min(window.innerWidth - 68, Math.max(16, viaElement.rect.right + 8)),
          y: Math.min(window.innerHeight - 68, Math.max(16, viaElement.rect.top - 6)),
        });
        setHighlightRect(viaElement.rect);
        setShowClickRipple(true);
      } else {
        setStepStatusText(`Navigating to ${target.area}...`);
      }

      navigationTimerRef.current = window.setTimeout(() => {
        setShowClickRipple(false);
        // Perform safe navigation or modal opening (never auto-executes GUARDED_READ_ONLY mutations)
        executeSafePrereq(target);
        setStepStatusText(`Step 2/2 · Locating ${target.title}...`);

        // Poll up to 6 times (every 120ms) for the mounted target element in DOM
        let attempts = 0;
        const pollForTarget = () => {
          attempts++;
          const mounted = guideRegistry.findVisibleElement(target.id);
          if (mounted) {
            finishHighlightOnElement(mounted.rect, mounted.element);
          } else if (attempts < 7) {
            navigationTimerRef.current = window.setTimeout(pollForTarget, 120);
          } else {
            // Fallback to via element or show informative card in place
            const fallback = guideRegistry.findVisibleElement(viaId);
            if (fallback) {
              finishHighlightOnElement(fallback.rect, fallback.element);
            } else {
              setOrbState('Completed');
              setStepStatusText(null);
              setExpression(
                target.interactionPolicy === 'GUARDED_READ_ONLY' ? 'guarded' : 'happy'
              );
            }
          }
        };
        navigationTimerRef.current = window.setTimeout(pollForTarget, 160);
      }, 480);
    },
    [clearTimers, currentRoute, executeSafePrereq, flightPos, orbPos]
  );

  // Submit query to deterministic offline matching engine
  const handleRunSearch = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!query.trim()) return;

      clearTimers();
      setOrbState('Searching');
      setExpression('searching');
      setDisambiguationList([]);
      setNotFoundExplanation(null);

      navigationTimerRef.current = window.setTimeout(() => {
        const result = matchGuideQuery(query, currentRoute);
        if (result.status === 'MATCHED' && result.bestMatch) {
          guideToTarget(result.bestMatch.target);
        } else if (result.status === 'AMBIGUOUS') {
          setOrbState('Listening');
          setExpression('listening');
          setDisambiguationList(result.candidates);
          setNotFoundExplanation(result.explanation);
        } else {
          setOrbState('Listening');
          setExpression('confused');
          setNotFoundExplanation(result.explanation);
        }
      }, 220);
    },
    [clearTimers, currentRoute, guideToTarget, query]
  );

  // Pointer drag handlers for repositioning the floating orb
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (orbState === 'Guiding' || orbState === 'Highlighting') return;
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    const activeCoords = flightPos ?? orbPos;
    dragStartOffsetRef.current = {
      x: e.clientX - activeCoords.x,
      y: e.clientY - activeCoords.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDraggingRef.current) return;
    const newX = Math.max(
      14,
      Math.min(window.innerWidth - 66, e.clientX - dragStartOffsetRef.current.x)
    );
    const newY = Math.max(
      76,
      Math.min(window.innerHeight - 66, e.clientY - dragStartOffsetRef.current.y)
    );

    const prev = flightPos ?? orbPos;
    const deltaX = newX - prev.x;
    const deltaY = newY - prev.y;
    if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) {
      dragMovedRef.current = true;
    }

    setEyeVector({
      dx: Math.max(-4.5, Math.min(4.5, deltaX * 0.45)),
      dy: Math.max(-4.5, Math.min(4.5, deltaY * 0.45)),
    });
    setFlightPos(null);
    setOrbPos({ x: newX, y: newY });
    setDockSide(newX < window.innerWidth / 2 ? 'left' : 'right');
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setEyeVector({ dx: 0, dy: 0 });

    if (!dragMovedRef.current) {
      // Toggle between Idle and Listening panel
      if (orbState === 'Idle' || orbState === 'Cancelled') {
        setOrbState('Listening');
        setExpression('listening');
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else if (orbState === 'Listening') {
        handleCancelGuide();
      } else {
        setOrbState('Listening');
        setExpression('listening');
        setFlightPos(null);
        setHighlightRect(null);
      }
    }
  };

  const displayCoords = flightPos ?? orbPos;

  // Compute panel placement relative to the orb so it never clips off-screen
  const panelStyle = useMemo<React.CSSProperties>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const isLeftHalf = displayCoords.x < vw / 2;
    const leftPos = isLeftHalf
      ? Math.min(vw - 360, displayCoords.x + 64)
      : Math.max(16, displayCoords.x - 352);
    const topPos = Math.max(82, Math.min(vh - 440, displayCoords.y - 180));
    return {
      left: `${leftPos}px`,
      top: `${topPos}px`,
    };
  }, [displayCoords.x, displayCoords.y]);

  // Compute tooltip placement next to highlighted target element
  const tooltipStyle = useMemo<React.CSSProperties>(() => {
    if (!highlightRect) return panelStyle;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const cardWidth = 324;
    let left = highlightRect.left + highlightRect.width / 2 - cardWidth / 2;
    left = Math.max(16, Math.min(vw - cardWidth - 16, left));

    const spaceBelow = vh - highlightRect.bottom;
    const top =
      spaceBelow > 210
        ? highlightRect.bottom + 14
        : Math.max(76, highlightRect.top - 196);

    return {
      left: `${left}px`,
      top: `${top}px`,
      width: `${cardWidth}px`,
    };
  }, [highlightRect, panelStyle]);

  // Compute cursor pointer angle pointing from the orb toward the highlighted target center
  const cursorAngleDeg = useMemo(() => {
    if (!highlightRect) return -15;
    const targetCx = highlightRect.left + highlightRect.width / 2;
    const targetCy = highlightRect.top + highlightRect.height / 2;
    const orbCx = displayCoords.x + 26;
    const orbCy = displayCoords.y + 26;
    const rad = Math.atan2(targetCy - orbCy, targetCx - orbCx);
    return Math.round((rad * 180) / Math.PI) + 135;
  }, [highlightRect, displayCoords.x, displayCoords.y]);

  return (
    <>
      {/* 1. TARGET HIGHLIGHT RING & CONCENTRIC RIPPLE OVERLAY */}
      {highlightRect &&
        (orbState === 'Guiding' ||
          orbState === 'Highlighting' ||
          orbState === 'Completed') && (
          <div
            data-testid="guide-highlight-ring"
            className="pointer-events-none fixed z-[9995] transition-all duration-300 ease-out"
            style={{
              left: `${highlightRect.left - 6}px`,
              top: `${highlightRect.top - 6}px`,
              width: `${highlightRect.width + 12}px`,
              height: `${highlightRect.height + 12}px`,
              borderRadius: '14px',
            }}
          >
            {/* Glowing cyan-to-violet border ring */}
            <div
              className={`h-full w-full rounded-[14px] border-2 ${
                activeTarget?.interactionPolicy === 'GUARDED_READ_ONLY'
                  ? 'border-amber-500 shadow-[0_0_0_4px_rgba(245,158,11,0.22),0_0_24px_rgba(245,158,11,0.45)]'
                  : 'border-indigo-500 shadow-[0_0_0_4px_rgba(99,102,241,0.22),0_0_26px_rgba(56,189,248,0.5)]'
              }`}
            />
            {/* Click burst / concentric ripple pulse */}
            {showClickRipple && (
              <div className="absolute inset-0 animate-ping rounded-[14px] border-2 border-sky-400 opacity-75" />
            )}
          </div>
        )}

      {/* 2. SCULPTED 3D DELTA CURSOR + TASK CURSOR ICON BADGE NEXT TO TARGET */}
      {highlightRect &&
        activeTarget &&
        (orbState === 'Guiding' ||
          orbState === 'Highlighting' ||
          orbState === 'Completed') && (
          <div
            data-testid="guide-3d-cursor"
            className="pointer-events-none fixed z-[9997] flex items-center gap-1.5 transition-all duration-500 ease-out"
            style={{
              left: `${Math.min(
                (typeof window !== 'undefined' ? window.innerWidth : 1280) - 90,
                Math.max(12, highlightRect.left + highlightRect.width - 14)
              )}px`,
              top: `${Math.max(12, highlightRect.top + highlightRect.height - 12)}px`,
            }}
          >
            <Sculpted3DDeltaCursor size={34} angleDeg={cursorAngleDeg} />
            <div className="flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 px-1.5 py-1 shadow-md backdrop-blur-md">
              <TaskCursorMatrixIcon
                variant={activeTarget.cursorVariant}
                tone={activeTarget.cursorTone}
                size={18}
              />
            </div>
          </div>
        )}

      {/* 3. COMPLETED / HIGHLIGHTING EXPLANATION CARD */}
      {activeTarget &&
        (orbState === 'Highlighting' || orbState === 'Completed') && (
          <div
            data-testid="guide-explanation-card"
            role="dialog"
            aria-label={`Guide explanation for ${activeTarget.title}`}
            className="fixed z-[9998] rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 text-slate-900 shadow-[0_18px_40px_rgba(15,23,42,0.16)] backdrop-blur-xl transition-all duration-300"
            style={tooltipStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                  <TaskCursorMatrixIcon
                    variant={activeTarget.cursorVariant}
                    tone={activeTarget.cursorTone}
                    size={20}
                  />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                      {activeTarget.area}
                    </span>
                    <span className="text-[10px] text-slate-400">•</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {activeTarget.cursorVariant}
                    </span>
                  </div>
                  <h4 className="text-xs font-bold leading-snug text-slate-900">
                    {activeTarget.title}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelGuide}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Close Guide (Esc)"
              >
                ✕
              </button>
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
              {activeTarget.description}
            </p>

            {/* Safety Guard Policy Notice for GUARDED_READ_ONLY controls */}
            {activeTarget.interactionPolicy === 'GUARDED_READ_ONLY' ? (
              <div
                data-testid="guide-safety-guard-badge"
                className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-2 text-[10px] leading-relaxed text-amber-900"
              >
                <div className="font-bold uppercase tracking-wider text-amber-800">
                  Human Confirmation Required
                </div>
                <div className="mt-0.5 text-amber-800/90">
                  {activeTarget.safetyNotice ??
                    'The Guide Orb points you here safely and never executes irreversible mutations automatically.'}
                </div>
              </div>
            ) : (
              <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  100% Offline Verified Control
                </span>
                <span>Press Esc to dismiss</span>
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => {
                  setFlightPos(null);
                  setHighlightRect(null);
                  setOrbState('Listening');
                  setExpression('listening');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Ask Another
              </button>
              <button
                type="button"
                onClick={handleCancelGuide}
                className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        )}

      {/* 4. LISTENING / SEARCHING COMMAND PANEL */}
      {(orbState === 'Listening' || orbState === 'Searching') && (
        <div
          data-testid="guide-command-panel"
          role="dialog"
          aria-label="ReliefMesh Offline Guide Orb Command Panel"
          className="fixed z-[9998] w-[344px] rounded-2xl border border-slate-200/95 bg-white/95 p-3.5 text-slate-900 shadow-[0_20px_50px_rgba(15,23,42,0.18)] backdrop-blur-xl"
          style={panelStyle}
        >
          {/* Header with Left / Right Panel Dock Switcher */}
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div className="flex items-center gap-2">
              <Sculpted3DDeltaCursor size={22} angleDeg={-12} />
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold tracking-tight text-slate-900">
                    ReliefMesh Guide Orb
                  </span>
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-700">
                    OFFLINE
                  </span>
                </div>
                <p className="text-[10px] text-slate-500">
                  Page-aware end-to-end UI navigator & safety guard
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => snapToSide(dockSide === 'left' ? 'right' : 'left')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                title="Dock Orb to Left or Right side of panel"
              >
                {dockSide === 'left' ? 'Dock Right →' : '← Dock Left'}
              </button>
              <button
                type="button"
                onClick={handleCancelGuide}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Close (Esc)"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Search input form */}
          <form onSubmit={handleRunSearch} className="relative">
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (expression === 'confused') setExpression('listening');
              }}
              placeholder="e.g. show disaster alerts, track a vehicle..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/90 py-2 pl-3 pr-16 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="absolute right-1.5 top-1.5 rounded-lg bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-600"
            >
              {orbState === 'Searching' ? '...' : 'Guide'}
            </button>
          </form>

          {/* Disambiguation List if multiple controls match closely */}
          {disambiguationList.length > 0 && (
            <div
              data-testid="guide-disambiguation-list"
              className="mt-2.5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-2"
            >
              <div className="mb-1.5 text-[10px] font-semibold text-indigo-900">
                {notFoundExplanation}
              </div>
              <div className="space-y-1">
                {disambiguationList.map((match) => (
                  <button
                    key={match.target.id}
                    type="button"
                    onClick={() => guideToTarget(match.target)}
                    className="flex w-full items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-left text-[11px] shadow-xs hover:bg-indigo-50"
                  >
                    <div className="flex items-center gap-2">
                      <TaskCursorMatrixIcon
                        variant={match.target.cursorVariant}
                        tone={match.target.cursorTone}
                        size={16}
                      />
                      <div>
                        <div className="font-semibold text-slate-900">
                          {match.target.title}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {match.target.area}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-indigo-600">
                      {match.score}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Not Found Explanation */}
          {notFoundExplanation && disambiguationList.length === 0 && (
            <div
              data-testid="guide-not-found-banner"
              className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900"
            >
              {notFoundExplanation}
            </div>
          )}

          {/* Functional Area Filter Tabs */}
          <div className="mt-2.5 flex gap-1 overflow-x-auto pb-1 no-scrollbar">
            {[
              'ALL',
              'Explore',
              'Disaster Alerts',
              'Relief Camps',
              'Warehouse Inventory',
              'Fleet Tracking',
              'Route Planning',
              'Relief Requests',
              'Dispatch Coordination',
              'Delivery Verification',
              'Analytics and Reports',
              'Settings',
            ].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors ${
                  activeCategory === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat === 'ALL' ? 'Page Quick Actions' : cat}
              </button>
            ))}
          </div>

          {/* Quick Action Suggestions from Registered Targets */}
          <div className="mt-2 max-h-[196px] space-y-1 overflow-y-auto pr-0.5">
            {contextualSuggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`guide-suggestion-${item.id}`}
                onClick={() => guideToTarget(item)}
                className="group flex w-full items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-left transition-colors hover:border-indigo-200 hover:bg-indigo-50/50"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white shadow-2xs">
                    <TaskCursorMatrixIcon
                      variant={item.cursorVariant}
                      tone={item.cursorTone}
                      size={16}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-slate-800 group-hover:text-indigo-950">
                      {item.title}
                    </div>
                    <div className="truncate text-[10px] text-slate-500">
                      {item.area} •{' '}
                      {item.interactionPolicy === 'GUARDED_READ_ONLY'
                        ? 'Guarded (Read-Only)'
                        : item.route === '*' || item.route === currentRoute
                        ? 'On Screen'
                        : `Route ${item.route}`}
                    </div>
                  </div>
                </div>
                <span className="ml-2 shrink-0 text-[10px] font-semibold text-indigo-600 opacity-0 transition-opacity group-hover:opacity-100">
                  Guide →
                </span>
              </button>
            ))}
          </div>

          {/* Cursor Icon Matrix Legend Footer */}
          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[9px] text-slate-500">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <TaskCursorMatrixIcon variant="delta-burst" tone="solid" size={13} />
                Nav
              </span>
              <span className="inline-flex items-center gap-1">
                <TaskCursorMatrixIcon variant="delta-ripple" tone="slate" size={13} />
                Inspect
              </span>
              <span className="inline-flex items-center gap-1">
                <TaskCursorMatrixIcon variant="arrow-burst" tone="solid" size={13} />
                Modal
              </span>
              <span className="inline-flex items-center gap-1">
                <TaskCursorMatrixIcon variant="arrow-ripple" tone="outline" size={13} />
                Guarded
              </span>
            </div>
            <span className="font-mono text-[9px] text-slate-400">Drag orb anywhere</span>
          </div>
        </div>
      )}

      {/* 5. STEP STATUS PILL DURING FLIGHT */}
      {stepStatusText && orbState === 'Guiding' && (
        <div
          className="pointer-events-none fixed z-[9998] rounded-xl border border-indigo-200 bg-slate-900/95 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md transition-all duration-300"
          style={{
            left: `${Math.max(16, Math.min(window.innerWidth - 240, displayCoords.x - 80))}px`,
            top: `${Math.max(16, displayCoords.y - 38)}px`,
          }}
        >
          {stepStatusText}
        </div>
      )}

      {/* 6. THE FLOATING GUIDE ORB (~52px diameter, dark indigo glass center, cyan-to-violet rim, 2 vertical glowing silver-white pill eyes, sparkles) */}
      <button
        type="button"
        data-testid="reliefmesh-guide-orb"
        aria-label="ReliefMesh Interactive Guide Orb"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className={`fixed z-[9999] flex h-[54px] w-[54px] select-none items-center justify-center rounded-full focus:outline-none ${
          isDraggingRef.current
            ? 'cursor-grabbing transition-none'
            : 'cursor-grab transition-all duration-500 ease-out'
        }`}
        style={{
          left: `${displayCoords.x}px`,
          top: `${displayCoords.y}px`,
        }}
      >
        {/* Outer breathing cyan-to-violet aura */}
        <span
          className={`pointer-events-none absolute -inset-1.5 rounded-full opacity-85 blur-md transition-all duration-500 ${
            orbState === 'Searching' || orbState === 'Guiding'
              ? 'animate-pulse bg-gradient-to-tr from-sky-400 via-indigo-500 to-fuchsia-500 opacity-100'
              : expression === 'guarded'
              ? 'bg-gradient-to-tr from-amber-400 via-indigo-500 to-violet-500'
              : 'bg-gradient-to-tr from-cyan-400/75 via-indigo-500/80 to-violet-500/85'
          }`}
        />

        {/* Orbiting Sparkle Particles matching reference image 1 */}
        <span
          className="pointer-events-none absolute -right-1.5 -top-1.5 h-1.5 w-1.5 rounded-full bg-sky-200 shadow-[0_0_8px_#38bdf8]"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute -left-2 bottom-2 h-1 w-1 rounded-full bg-indigo-200 shadow-[0_0_6px_#a855f7]"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute bottom-0 -right-1 h-1 w-1 rounded-full bg-cyan-200 shadow-[0_0_6px_#38bdf8]"
          aria-hidden="true"
        />

        {/* 52px Translucent Dark Indigo Glass Sphere with Cyan-to-Violet Rim */}
        <span
          className="relative flex h-[52px] w-[52px] items-center justify-center rounded-full border-[2.5px] border-indigo-200/75 shadow-[inset_0_-8px_16px_rgba(168,85,247,0.45),inset_0_6px_12px_rgba(255,255,255,0.35),0_10px_25px_rgba(15,23,42,0.5)]"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, #2e2a5a 0%, #13112b 52%, #090817 85%, #3b1d5e 100%)',
          }}
        >
          {/* Top-left curved glass reflection highlight */}
          <span
            className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-6 -rotate-18 rounded-full bg-gradient-to-b from-white/35 to-transparent blur-[0.5px]"
            aria-hidden="true"
          />

          {/* Two Vertical Glowing Silver-White Pill-Shaped Eyes with Facial Expressions */}
          <span
            data-testid={`orb-face-${expression}`}
            className="relative flex items-center justify-center gap-[5px] transition-transform duration-200"
            style={{
              transform: `translate(${eyeVector.dx - 3}px, ${eyeVector.dy - 1}px)`,
            }}
          >
            {expression === 'happy' ? (
              /* Happy / Completed Expression: luminous upward arcs */
              <>
                <span className="h-[11px] w-[6px] rounded-t-full border-t-[3px] border-white bg-gradient-to-b from-white to-indigo-200 shadow-[0_0_10px_#ffffff]" />
                <span className="h-[11px] w-[6px] rounded-t-full border-t-[3px] border-white bg-gradient-to-b from-white to-indigo-200 shadow-[0_0_10px_#ffffff]" />
              </>
            ) : expression === 'guarded' ? (
              /* Cautious / Safety Guard Expression: focused silver-amber pill eyes */
              <>
                <span className="h-[10px] w-[5.5px] rounded-full bg-gradient-to-b from-white via-amber-100 to-amber-300 shadow-[0_0_10px_#fbbf24]" />
                <span className="h-[10px] w-[5.5px] rounded-full bg-gradient-to-b from-white via-amber-100 to-amber-300 shadow-[0_0_10px_#fbbf24]" />
              </>
            ) : expression === 'confused' ? (
              /* Confused / Not-Found Expression: asymmetric pill eyes */
              <>
                <span className="h-[13px] w-[5.5px] -rotate-6 rounded-full bg-gradient-to-b from-white to-slate-300 shadow-[0_0_10px_#ffffff]" />
                <span className="h-[9px] w-[5.5px] rotate-6 rounded-full bg-gradient-to-b from-white to-slate-300 shadow-[0_0_10px_#ffffff]" />
              </>
            ) : expression === 'searching' ? (
              /* Searching Expression: scanning luminous pill eyes */
              <>
                <span className="h-[12px] w-[5.5px] animate-bounce rounded-full bg-gradient-to-b from-white to-sky-200 shadow-[0_0_12px_#38bdf8]" />
                <span
                  className="h-[12px] w-[5.5px] animate-bounce rounded-full bg-gradient-to-b from-white to-sky-200 shadow-[0_0_12px_#38bdf8]"
                  style={{ animationDelay: '120ms' }}
                />
              </>
            ) : (
              /* Idle / Listening / Guiding: signature twin vertical glowing silver-white pill eyes from reference image 1 */
              <>
                <span
                  className={`w-[5.5px] rounded-full bg-gradient-to-b from-white via-slate-100 to-indigo-200 shadow-[0_0_10px_rgba(255,255,255,0.95)] transition-all duration-200 ${
                    expression === 'listening' ? 'h-[16px]' : 'h-[14px]'
                  }`}
                />
                <span
                  className={`w-[5.5px] rounded-full bg-gradient-to-b from-white via-slate-100 to-indigo-200 shadow-[0_0_10px_rgba(255,255,255,0.95)] transition-all duration-200 ${
                    expression === 'listening' ? 'h-[16px]' : 'h-[14px]'
                  }`}
                />
              </>
            )}
          </span>
        </span>
      </button>
    </>
  );
};
