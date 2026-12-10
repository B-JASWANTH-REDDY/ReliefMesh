import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import L from 'leaflet';
import { MAP_CENTER, MAP_DEFAULT_ZOOM } from '../data/initialState.ts';
import { interpolateAlongPolyline } from '../services/geoUtils.ts';
import { getAvailableStock } from '../services/stockAllocator.ts';
import {
  formatCargoSummary,
  type DispatchProposal,
  type HazardZone,
  type LatLngTuple,
  type MapLayerId,
  type OperationalReport,
  type ReliefCamp,
  type RoadSegment,
  type SupplyTruck,
  type Warehouse,
  type WeatherObservation,
} from '../types/domain.ts';
import type { LiveGpsFix } from '../hooks/useLiveGps.ts';
import type {
  CrowdsourcedReliefCamp,
  DisasterCategory,
  DiscoveredFacility,
  FieldIncidentRecord,
  GlobalDisasterFeature,
  GlobalShelterFeature,
  LiveDisasterAlert,
  OsrmRouteResult,
} from '../types/live.ts';
import { sanitizeExternalUrl } from '../lib/security.ts';

export type MapTileStyle = 'OSM' | 'TOPO';

export interface SelectedMapEntity {
  kind: 'WAREHOUSE' | 'CAMP' | 'TRUCK';
  id: string;
}

export interface CommandMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  recenter: () => void;
  flyToCoords: (coords: LatLngTuple, zoom?: number) => void;
}

interface CommandMapProps {
  regionCenter?: LatLngTuple;
  regionZoom?: number;
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  roadSegments: RoadSegment[];
  hazards: HazardZone[];
  weather: WeatherObservation | undefined;
  pendingProposal: DispatchProposal | null;
  selectedEntity: SelectedMapEntity | null;
  lowBandwidth: boolean;
  tileStyle: MapTileStyle;
  is3D: boolean;
  showRoadGraph: boolean;
  enabledLayers?: Set<MapLayerId>;
  operationalReports?: OperationalReport[];
  projectedWaypoints?: LatLngTuple[] | null;
  discoveredFacilities?: DiscoveredFacility[];
  liveIncidents?: FieldIncidentRecord[];
  liveAlerts?: LiveDisasterAlert[];
  liveOsrmRoute?: OsrmRouteResult | null;
  liveGpsFix?: LiveGpsFix | null;
  globalDisasters?: GlobalDisasterFeature[];
  enabledDisasterCategories?: Record<DisasterCategory, boolean>;
  globalShelters?: GlobalShelterFeature[];
  showOsmShelters?: boolean;
  showOsmHospitals?: boolean;
  volunteerCamps?: CrowdsourcedReliefCamp[];
  showVolunteerCamps?: boolean;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onSelectFacility?: (facility: DiscoveredFacility) => void;
  onSelectIncident?: (incident: FieldIncidentRecord) => void;
  onRouteToSafeCoords?: (targetCoords: LatLngTuple, targetName: string) => void;
  onUpvoteVolunteerCamp?: (campId: string) => void;
  onInspectDisasterArea?: (coords: LatLngTuple) => void;
  onTruckDelivered: (truckId: string) => void;
}

interface InlineMeter {
  label: string;
  valueText: string;
  percent: number;
  color: string;
}

function buildWeatherBadgeText(weather: WeatherObservation | undefined): {
  text: string;
  bg: string;
  fg: string;
} {
  if (weather?.available && weather.temperatureC !== null) {
    const shortCond = weather.condition.length > 14 ? `${weather.condition.slice(0, 13)}…` : weather.condition;
    return {
      text: `${weather.temperatureC.toFixed(0)}°C · ${shortCond}`,
      bg: 'rgba(11, 44, 242, 0.1)',
      fg: '#0b2cf2',
    };
  }
  return {
    text: 'Weather N/A',
    bg: 'rgba(20, 22, 25, 0.08)',
    fg: '#555c62',
  };
}

// 100% XSS-safe DOM rich card builder with strict wrapping so text never overflows outside the box
function createRichMarkerCardElement(params: {
  kicker: string;
  title: string;
  statusText: string;
  statusColor: string;
  weather: WeatherObservation | undefined;
  meters: InlineMeter[];
  footerNote?: string;
}): HTMLElement {
  const root = document.createElement('div');
  root.style.padding = '12px 13px';
  root.style.width = '100%';
  root.style.maxWidth = '100%';
  root.style.boxSizing = 'border-box';
  root.style.whiteSpace = 'normal';
  root.style.overflow = 'hidden';
  root.style.overflowWrap = 'anywhere';
  root.style.wordBreak = 'break-word';
  root.style.fontFamily = "'Plus Jakarta Sans', sans-serif";

  // Top row: Kicker + Compact Live Weather Badge (never overflows right edge)
  const topRow = document.createElement('div');
  topRow.style.display = 'flex';
  topRow.style.alignItems = 'center';
  topRow.style.justifyContent = 'space-between';
  topRow.style.gap = '6px';
  topRow.style.minWidth = '0';

  const kickerEl = document.createElement('span');
  kickerEl.textContent = params.kicker;
  kickerEl.style.fontSize = '9.5px';
  kickerEl.style.fontWeight = '600';
  kickerEl.style.color = '#6c7278';
  kickerEl.style.minWidth = '0';
  kickerEl.style.flex = '1 1 auto';
  kickerEl.style.overflow = 'hidden';
  kickerEl.style.textOverflow = 'ellipsis';
  kickerEl.style.whiteSpace = 'nowrap';
  topRow.appendChild(kickerEl);

  const wx = buildWeatherBadgeText(params.weather);
  const wxBadge = document.createElement('span');
  wxBadge.textContent = wx.text;
  wxBadge.style.fontSize = '9px';
  wxBadge.style.fontWeight = '600';
  wxBadge.style.fontFamily = "'IBM Plex Mono', monospace";
  wxBadge.style.padding = '2px 6px';
  wxBadge.style.borderRadius = '999px';
  wxBadge.style.background = wx.bg;
  wxBadge.style.color = wx.fg;
  wxBadge.style.whiteSpace = 'nowrap';
  wxBadge.style.flexShrink = '0';
  wxBadge.style.maxWidth = '122px';
  wxBadge.style.overflow = 'hidden';
  wxBadge.style.textOverflow = 'ellipsis';
  topRow.appendChild(wxBadge);

  root.appendChild(topRow);

  // Title + Status Row
  const titleRow = document.createElement('div');
  titleRow.style.display = 'flex';
  titleRow.style.alignItems = 'flex-start';
  titleRow.style.justifyContent = 'space-between';
  titleRow.style.gap = '8px';
  titleRow.style.marginTop = '5px';
  titleRow.style.paddingBottom = '8px';
  titleRow.style.borderBottom = '1px solid rgba(20, 22, 25, 0.08)';
  titleRow.style.minWidth = '0';

  const titleEl = document.createElement('div');
  titleEl.textContent = params.title;
  titleEl.style.fontSize = '13px';
  titleEl.style.fontWeight = '700';
  titleEl.style.color = '#141619';
  titleEl.style.lineHeight = '1.28';
  titleEl.style.minWidth = '0';
  titleEl.style.flex = '1 1 auto';
  titleEl.style.overflowWrap = 'anywhere';
  titleEl.style.display = '-webkit-box';
  titleEl.style.webkitLineClamp = '2';
  titleEl.style.webkitBoxOrient = 'vertical';
  titleEl.style.overflow = 'hidden';
  titleRow.appendChild(titleEl);

  const statusPill = document.createElement('span');
  statusPill.style.display = 'inline-flex';
  statusPill.style.alignItems = 'center';
  statusPill.style.gap = '4px';
  statusPill.style.fontSize = '9px';
  statusPill.style.fontWeight = '700';
  statusPill.style.fontFamily = "'IBM Plex Mono', monospace";
  statusPill.style.color = params.statusColor;
  statusPill.style.whiteSpace = 'nowrap';
  statusPill.style.flexShrink = '0';
  statusPill.style.paddingTop = '2px';

  const dot = document.createElement('span');
  dot.style.width = '6px';
  dot.style.height = '6px';
  dot.style.borderRadius = '999px';
  dot.style.background = params.statusColor;
  statusPill.appendChild(dot);

  const statusTxt = document.createElement('span');
  statusTxt.textContent = params.statusText;
  statusPill.appendChild(statusTxt);
  titleRow.appendChild(statusPill);

  root.appendChild(titleRow);

  // Inline Supply / Progress Meters
  const metersWrap = document.createElement('div');
  metersWrap.style.marginTop = '8px';
  metersWrap.style.display = 'flex';
  metersWrap.style.flexDirection = 'column';
  metersWrap.style.gap = '6px';

  for (const m of params.meters) {
    const item = document.createElement('div');
    item.style.minWidth = '0';

    const labelRow = document.createElement('div');
    labelRow.style.display = 'flex';
    labelRow.style.justifyContent = 'space-between';
    labelRow.style.alignItems = 'center';
    labelRow.style.gap = '6px';
    labelRow.style.fontSize = '10px';
    labelRow.style.marginBottom = '3px';

    const lbl = document.createElement('span');
    lbl.textContent = m.label;
    lbl.style.color = '#555c62';
    lbl.style.fontWeight = '500';
    lbl.style.minWidth = '0';
    lbl.style.overflow = 'hidden';
    lbl.style.textOverflow = 'ellipsis';
    lbl.style.whiteSpace = 'nowrap';

    const val = document.createElement('span');
    val.textContent = m.valueText;
    val.style.color = '#141619';
    val.style.fontWeight = '600';
    val.style.fontFamily = "'IBM Plex Mono', monospace";
    val.style.flexShrink = '0';
    val.style.maxWidth = '155px';
    val.style.overflow = 'hidden';
    val.style.textOverflow = 'ellipsis';
    val.style.whiteSpace = 'nowrap';

    labelRow.appendChild(lbl);
    labelRow.appendChild(val);
    item.appendChild(labelRow);

    const track = document.createElement('div');
    track.style.width = '100%';
    track.style.height = '4.5px';
    track.style.borderRadius = '999px';
    track.style.background = 'rgba(20, 22, 25, 0.1)';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.width = `${Math.max(4, Math.min(100, m.percent))}%`;
    fill.style.height = '100%';
    fill.style.borderRadius = '999px';
    fill.style.background = m.color;

    track.appendChild(fill);
    item.appendChild(track);
    metersWrap.appendChild(item);
  }

  root.appendChild(metersWrap);

  if (params.footerNote) {
    const foot = document.createElement('div');
    foot.textContent = params.footerNote;
    foot.style.marginTop = '8px';
    foot.style.paddingTop = '6px';
    foot.style.borderTop = '1px solid rgba(20, 22, 25, 0.08)';
    foot.style.fontSize = '10px';
    foot.style.lineHeight = '1.38';
    foot.style.color = '#6c7278';
    foot.style.fontFamily = "'IBM Plex Mono', monospace";
    foot.style.whiteSpace = 'normal';
    foot.style.wordBreak = 'break-word';
    foot.style.overflowWrap = 'anywhere';
    foot.style.display = '-webkit-box';
    foot.style.webkitLineClamp = '2';
    foot.style.webkitBoxOrient = 'vertical';
    foot.style.overflow = 'hidden';
    root.appendChild(foot);
  }

  return root;
}

// Frosted circular halo pin with inline micro-meter ring & label
function createFrostedPinIcon(
  badgeText: string,
  ringColor: string,
  isSelected: boolean,
  variant: 'warehouse' | 'camp' | 'truck',
): L.DivIcon {
  const outer = document.createElement('div');
  outer.style.position = 'relative';
  outer.style.width = isSelected ? '40px' : '34px';
  outer.style.height = isSelected ? '40px' : '34px';
  outer.style.borderRadius = '999px';
  outer.style.display = 'flex';
  outer.style.alignItems = 'center';
  outer.style.justifyContent = 'center';
  outer.style.background = isSelected
    ? 'radial-gradient(circle, rgba(11, 44, 242, 0.65) 0%, rgba(11, 44, 242, 0.24) 70%, rgba(255,255,255,0.22) 100%)'
    : 'radial-gradient(circle, rgba(96, 108, 100, 0.62) 0%, rgba(138, 148, 142, 0.3) 68%, rgba(255,255,255,0.18) 100%)';
  outer.style.backdropFilter = 'blur(5px)';
  outer.style.border = `2.2px solid ${isSelected ? '#0b2cf2' : ringColor}`;
  outer.style.boxShadow = isSelected
    ? '0 6px 18px rgba(11, 44, 242, 0.38)'
    : '0 4px 12px rgba(20, 22, 25, 0.18)';

  const core = document.createElement('div');
  core.style.width = variant === 'truck' ? '10px' : '8px';
  core.style.height = variant === 'truck' ? '10px' : '8px';
  core.style.borderRadius = variant === 'warehouse' ? '2px' : '999px';
  core.style.background = '#ffffff';
  core.style.boxShadow = '0 1px 4px rgba(0, 0, 0, 0.3)';
  outer.appendChild(core);

  const badge = document.createElement('span');
  badge.textContent = badgeText;
  badge.style.position = 'absolute';
  badge.style.top = '-8px';
  badge.style.right = '-10px';
  badge.style.padding = '1px 5px';
  badge.style.borderRadius = '999px';
  badge.style.background = isSelected ? '#0b2cf2' : 'rgba(255, 255, 255, 0.94)';
  badge.style.color = isSelected ? '#ffffff' : '#141619';
  badge.style.fontFamily = "'IBM Plex Mono', monospace";
  badge.style.fontSize = '9.5px';
  badge.style.fontWeight = '700';
  badge.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.16)';
  badge.style.whiteSpace = 'nowrap';
  outer.appendChild(badge);

  const size = isSelected ? 40 : 34;
  return L.divIcon({
    html: outer,
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

// Low-Bandwidth Zero-Tile SVG Map with Hover/Click Supply Meters + Weather Badge
const LowBandwidthVectorMap: React.FC<{
  warehouses: Warehouse[];
  camps: ReliefCamp[];
  trucks: SupplyTruck[];
  roadSegments: RoadSegment[];
  hazards: HazardZone[];
  weather: WeatherObservation | undefined;
  pendingProposal: DispatchProposal | null;
  animatedCoords: Record<string, LatLngTuple>;
  onSelectEntity: (entity: SelectedMapEntity) => void;
}> = ({
  warehouses,
  camps,
  trucks,
  roadSegments,
  hazards,
  weather,
  pendingProposal,
  animatedCoords,
  onSelectEntity,
}) => {
  const [hovered, setHovered] = useState<{
    title: string;
    status: string;
    meters: InlineMeter[];
  } | null>(null);

  const minLat = 16.42;
  const maxLat = 16.595;
  const minLng = 80.55;
  const maxLng = 80.765;

  const project = ([lat, lng]: LatLngTuple): [number, number] => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 1060 + 70;
    const y = ((maxLat - lat) / (maxLat - minLat)) * 560 + 90;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };

  const toPoints = (coords: LatLngTuple[]) =>
    coords.map((pt) => project(pt).join(',')).join(' ');

  const wx = buildWeatherBadgeText(weather);

  return (
    <div className="relative w-full h-full bg-[#e5e7e9] flex items-center justify-center">
      <svg
        viewBox="0 0 1200 740"
        className="w-full h-full"
        role="img"
        aria-label="Low-bandwidth vector map of Vijayawada corridor"
      >
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
          <line
            key={`v-${i}`}
            x1={i * 100}
            y1={0}
            x2={i * 100}
            y2={740}
            stroke="rgba(20, 22, 25, 0.06)"
            strokeWidth="1"
          />
        ))}
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <line
            key={`h-${i}`}
            x1={0}
            y1={i * 105}
            x2={1200}
            y2={i * 105}
            stroke="rgba(20, 22, 25, 0.06)"
            strokeWidth="1"
          />
        ))}

        {roadSegments.map((seg) => (
          <polyline
            key={seg.id}
            points={toPoints(seg.waypoints)}
            fill="none"
            stroke={seg.blocked ? '#e8554e' : '#8d969c'}
            strokeWidth={seg.blocked ? '3' : '2'}
            strokeDasharray={seg.blocked ? '6 5' : undefined}
          />
        ))}

        {hazards
          .filter((h) => h.active)
          .map((h) => (
            <polygon
              key={h.id}
              points={toPoints(h.polygon)}
              fill="rgba(232, 85, 78, 0.24)"
              stroke="#e8554e"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
          ))}

        {trucks.map((tr) => (
          <polyline
            key={`r-${tr.id}`}
            points={toPoints(tr.routeWaypoints)}
            fill="none"
            stroke={
              tr.status === 'BLOCKED'
                ? '#e8554e'
                : tr.status === 'REROUTED'
                  ? '#0b2cf2'
                  : '#3ea35c'
            }
            strokeWidth={tr.status === 'REROUTED' ? '3.5' : '2.2'}
            strokeDasharray={tr.status === 'REROUTED' ? '2 8' : undefined}
            strokeLinecap="round"
          />
        ))}

        {pendingProposal && pendingProposal.detourWaypoints.length >= 2 && (
          <polyline
            points={toPoints(pendingProposal.detourWaypoints)}
            fill="none"
            stroke="#0b2cf2"
            strokeWidth="4.5"
            strokeDasharray="2 9"
            strokeLinecap="round"
            className="rm-route-dotted"
          />
        )}

        {warehouses.map((w) => {
          const [x, y] = project(w.coords);
          const color =
            w.status === 'OFFLINE'
              ? '#e8554e'
              : w.status === 'LOW_STOCK'
                ? '#e6b835'
                : '#42b862';
          return (
            <g
              key={w.id}
              transform={`translate(${x},${y})`}
              className="cursor-pointer"
              onMouseEnter={() =>
                setHovered({
                  title: w.name,
                  status: w.status,
                  meters: [
                    {
                      label: 'Medical Kits',
                      valueText: `${w.stock.medicalKits}/${w.capacity.medicalKits}`,
                      percent: Math.round((w.stock.medicalKits / w.capacity.medicalKits) * 100),
                      color: '#0b2cf2',
                    },
                    {
                      label: 'Water (L)',
                      valueText: `${w.stock.drinkingWaterL.toLocaleString()} L`,
                      percent: Math.round((w.stock.drinkingWaterL / w.capacity.drinkingWaterL) * 100),
                      color: '#42b862',
                    },
                  ],
                })
              }
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectEntity({ kind: 'WAREHOUSE', id: w.id })}
            >
              <circle r="15" fill="rgba(124,134,126,0.34)" stroke={color} strokeWidth="2" />
              <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill="#ffffff" />
              <text
                x="14"
                y="-6"
                fill="#141619"
                fontSize="11"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {w.id}
              </text>
            </g>
          );
        })}

        {camps.map((c) => {
          const [x, y] = project(c.coords);
          const color = c.priority === 'CRITICAL' ? '#e8554e' : '#e6b835';
          return (
            <g
              key={c.id}
              transform={`translate(${x},${y})`}
              className="cursor-pointer"
              onMouseEnter={() =>
                setHovered({
                  title: c.name,
                  status: c.priority,
                  meters: [
                    {
                      label: 'Medical Met',
                      valueText: `${c.delivered.medicalKits}/${c.required.medicalKits}`,
                      percent: Math.round((c.delivered.medicalKits / Math.max(1, c.required.medicalKits)) * 100),
                      color: '#e8554e',
                    },
                    {
                      label: 'Water Met',
                      valueText: `${c.delivered.drinkingWaterL.toLocaleString()}L`,
                      percent: Math.round((c.delivered.drinkingWaterL / Math.max(1, c.required.drinkingWaterL)) * 100),
                      color: '#0b2cf2',
                    },
                  ],
                })
              }
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectEntity({ kind: 'CAMP', id: c.id })}
            >
              <circle r="15" fill="rgba(124,134,126,0.34)" stroke={color} strokeWidth="2" />
              <circle r="4.5" fill="#ffffff" />
              <text
                x="14"
                y="4"
                fill="#141619"
                fontSize="11"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {c.id.replace('CAMP-', '')}
              </text>
            </g>
          );
        })}

        {trucks.map((tr) => {
          const [x, y] = project(animatedCoords[tr.id] ?? tr.currentCoords);
          const color =
            tr.status === 'BLOCKED'
              ? '#e8554e'
              : tr.status === 'REROUTED'
                ? '#0b2cf2'
                : '#42b862';
          return (
            <g
              key={tr.id}
              transform={`translate(${x},${y})`}
              className="cursor-pointer"
              onClick={() => onSelectEntity({ kind: 'TRUCK', id: tr.id })}
            >
              <circle r="13" fill="rgba(11, 44, 242, 0.25)" stroke={color} strokeWidth="2.5" />
              <circle r="4.5" fill="#ffffff" />
              <text
                x="0"
                y="-17"
                textAnchor="middle"
                fill="#141619"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {tr.id}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="fixed left-4 top-[132px] z-30 w-[240px] rounded-[14px] rm-liquid-surface p-3 pointer-events-none">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-[#141619] truncate">{hovered.title}</span>
            <span
              className="text-[9px] font-mono-num px-1.5 py-0.5 rounded-full shrink-0"
              style={{ background: wx.bg, color: wx.fg }}
            >
              {wx.text}
            </span>
          </div>
          <div className="mt-2 space-y-1.5">
            {hovered.meters.map((m) => (
              <div key={m.label}>
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#6c7278]">{m.label}</span>
                  <span className="font-mono-num font-semibold text-[#141619]">{m.valueText}</span>
                </div>
                <div className="h-1 rounded-full bg-black/10 mt-0.5 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${m.percent}%`, background: m.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const CommandMap = React.forwardRef<CommandMapHandle, CommandMapProps>(
  (
    {
      regionCenter,
      regionZoom,
      warehouses,
      camps,
      trucks,
      roadSegments,
      hazards,
      weather,
      pendingProposal,
      selectedEntity,
      lowBandwidth,
      tileStyle,
      is3D,
      showRoadGraph,
      enabledLayers,
      operationalReports,
      projectedWaypoints,
      discoveredFacilities,
      liveIncidents,
      liveAlerts,
      liveOsrmRoute,
      liveGpsFix,
      globalDisasters,
      enabledDisasterCategories,
      globalShelters,
      showOsmShelters = true,
      showOsmHospitals = true,
      volunteerCamps,
      showVolunteerCamps = true,
      onSelectEntity,
      onSelectFacility,
      onSelectIncident,
      onRouteToSafeCoords,
      onUpvoteVolunteerCamp,
      onInspectDisasterArea,
      onTruckDelivered,
    },
    ref,
  ) => {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const tileLayerRef = useRef<L.TileLayer | null>(null);
    const layersRef = useRef<{
      roads: L.LayerGroup;
      hazards: L.LayerGroup;
      routes: L.LayerGroup;
      facilities: L.LayerGroup;
      trucks: L.LayerGroup;
    } | null>(null);

    const truckMarkersRef = useRef<Map<string, L.Marker>>(new Map());
    const progressRef = useRef<Record<string, number>>({});
    const deliveredNotifiedRef = useRef<Set<string>>(new Set());
    const [svgTruckCoords, setSvgTruckCoords] = useState<Record<string, LatLngTuple>>({});
    const effectiveCenter: LatLngTuple = regionCenter ?? MAP_CENTER;
    const effectiveZoom = regionZoom ?? MAP_DEFAULT_ZOOM;

    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => mapRef.current?.zoomIn(),
        zoomOut: () => mapRef.current?.zoomOut(),
        recenter: () => mapRef.current?.flyTo(effectiveCenter, effectiveZoom, { duration: 0.7 }),
        flyToCoords: (coords: LatLngTuple, zoom = 13) =>
          mapRef.current?.flyTo(coords, zoom, { duration: 0.75 }),
      }),
      [effectiveCenter, effectiveZoom],
    );

    // Smoothly transition map view when operator switches to another city/region worldwide
    useEffect(() => {
      if (lowBandwidth || !mapRef.current) return;
      mapRef.current.flyTo(effectiveCenter, effectiveZoom, { duration: 0.85 });
    }, [effectiveCenter[0], effectiveCenter[1], effectiveZoom, lowBandwidth]);

    useEffect(() => {
      for (const tr of trucks) {
        if (tr.status === 'REROUTED' && (progressRef.current[tr.id] ?? 0) > 0.85) {
          progressRef.current[tr.id] = tr.progress;
          deliveredNotifiedRef.current.delete(tr.id);
        } else if (progressRef.current[tr.id] === undefined) {
          progressRef.current[tr.id] = tr.progress;
        }
        if (tr.status !== 'DELIVERED') {
          deliveredNotifiedRef.current.delete(tr.id);
        }
      }
    }, [trucks]);

    // Initialize Leaflet Map with Free Open-Source OpenStreetMap
    useEffect(() => {
      if (lowBandwidth || !mapContainerRef.current) return;

      const map = L.map(mapContainerRef.current, {
        center: MAP_CENTER,
        zoom: MAP_DEFAULT_ZOOM,
        zoomControl: false,
        attributionControl: true,
      });

      layersRef.current = {
        roads: L.layerGroup().addTo(map),
        hazards: L.layerGroup().addTo(map),
        routes: L.layerGroup().addTo(map),
        facilities: L.layerGroup().addTo(map),
        trucks: L.layerGroup().addTo(map),
      };
      mapRef.current = map;

      const containerEl = mapContainerRef.current;
      const resizeTimer = setTimeout(() => map.invalidateSize(), 150);
      const observer =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              map.invalidateSize({ animate: false });
            })
          : null;
      if (observer && containerEl) observer.observe(containerEl);

      return () => {
        clearTimeout(resizeTimer);
        observer?.disconnect();
        truckMarkersRef.current.clear();
        tileLayerRef.current = null;
        layersRef.current = null;
        map.remove();
        mapRef.current = null;
      };
    }, [lowBandwidth]);

    // Switch Free Open-Source OSM Tile Layer
    useEffect(() => {
      if (lowBandwidth || !mapRef.current) return;

      if (tileLayerRef.current) {
        mapRef.current.removeLayer(tileLayerRef.current);
      }

      const layer =
        tileStyle === 'TOPO'
          ? L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
              attribution: '© OpenStreetMap contributors · OpenTopoMap (CC-BY-SA)',
              maxZoom: 17,
            })
          : L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
              attribution: '© OpenStreetMap contributors',
              maxZoom: 19,
            });

      layer.addTo(mapRef.current);
      layer.bringToBack();
      tileLayerRef.current = layer;
    }, [lowBandwidth, tileStyle]);

    // Render OpenStreetMap Overlays with Rich Inline Supply Meters & Live Weather Badges on Hover AND Click
    useEffect(() => {
      if (lowBandwidth || !layersRef.current) return;
      const { roads, hazards: hazardLayer, routes, facilities, trucks: truckLayer } =
        layersRef.current;

      roads.clearLayers();
      hazardLayer.clearLayers();
      routes.clearLayers();
      facilities.clearLayers();
      truckLayer.clearLayers();
      truckMarkersRef.current.clear();

      const safePopupOptions: L.PopupOptions = {
        autoPanPaddingTopLeft: L.point(256, 112),
        autoPanPaddingBottomRight: L.point(304, 216),
      };

      const attachSmartRichTooltip = (
        layer: L.Layer,
        content: HTMLElement,
        coords: LatLngTuple,
        pinOffset = 18,
      ) => {
        const computePlacement = (): {
          direction: L.Direction;
          offset: L.PointExpression;
        } => {
          try {
            const activeMap = mapRef.current;
            if (!activeMap) {
              return { direction: 'top', offset: [0, -pinOffset] };
            }
            const pt = activeMap.latLngToContainerPoint(coords);
            const size = activeMap.getSize();
            if (pt.y < 245) {
              return { direction: 'bottom', offset: [0, pinOffset] };
            }
            if (pt.x < 275) {
              return { direction: 'right', offset: [pinOffset, 0] };
            }
            if (pt.x > size.x - 310) {
              return { direction: 'left', offset: [-pinOffset, 0] };
            }
            return { direction: 'top', offset: [0, -pinOffset] };
          } catch {
            return { direction: 'top', offset: [0, -pinOffset] };
          }
        };

        const initial = computePlacement();
        layer.bindTooltip(content, {
          direction: initial.direction,
          offset: initial.offset,
          className: 'rm-rich-tooltip',
          opacity: 1,
        });

        layer.on('mouseover', () => {
          const tt = layer.getTooltip();
          if (!tt) return;
          const next = computePlacement();
          tt.options.direction = next.direction;
          tt.options.offset = next.offset;
          tt.update();
        });
      };

      // 1. Vijayawada Road Corridor Graph
      if (showRoadGraph) {
        for (const seg of roadSegments) {
          L.polyline(seg.waypoints, {
            color: seg.blocked ? '#e8554e' : '#58646e',
            weight: seg.blocked ? 3.5 : 1.8,
            opacity: seg.blocked ? 0.9 : 0.45,
            dashArray: seg.blocked ? '6 6' : undefined,
          }).addTo(roads);
        }
      }

      // 2. Active Hazard Polygons with Hover & Click Weather + Severity Meters
      for (const hz of hazards) {
        if (!hz.active) continue;
        const poly = L.polygon(hz.polygon, {
          color: '#e8554e',
          weight: 2.2,
          dashArray: '6 4',
          fillColor: '#e8554e',
          fillOpacity: 0.24,
        });

        const buildHazardCard = () =>
          createRichMarkerCardElement({
            kicker: `Hazard Zone · ${hz.type.replace('_', ' ')}`,
            title: hz.name,
            statusText: hz.severity,
            statusColor: '#e8554e',
            weather,
            meters: [
              {
                label: 'Severity Risk',
                valueText: hz.severity === 'CRITICAL' ? '96%' : '74%',
                percent: hz.severity === 'CRITICAL' ? 96 : 74,
                color: '#e8554e',
              },
              {
                label: hz.waterDepthFt ? 'Flood Depth' : 'Corridor Closure',
                valueText: hz.waterDepthFt ? `${hz.waterDepthFt} ft` : `${hz.affectedRoadIds.length} span`,
                percent: hz.waterDepthFt ? Math.min(100, Math.round((hz.waterDepthFt / 6) * 100)) : 100,
                color: '#e6b835',
              },
            ],
            footerNote: `Closed: ${hz.affectedCorridor}`,
          });

        poly.bindPopup(buildHazardCard(), safePopupOptions);
        attachSmartRichTooltip(poly, buildHazardCard(), hz.center, 14);
        poly.addTo(hazardLayer);
      }

      // 3. Truck Routes
      for (const tr of trucks) {
        if (tr.blockedRouteWaypoints && tr.blockedRouteWaypoints.length >= 2) {
          L.polyline(tr.blockedRouteWaypoints, {
            color: '#e8554e',
            weight: 2.5,
            opacity: 0.55,
            dashArray: '5 6',
          }).addTo(routes);
        }
        if (tr.routeWaypoints.length >= 2) {
          const isRerouted = tr.status === 'REROUTED';
          const isBlocked = tr.status === 'BLOCKED';
          L.polyline(tr.routeWaypoints, {
            color: isBlocked ? '#e8554e' : isRerouted ? '#0b2cf2' : '#2f8f53',
            weight: isRerouted ? 4.2 : 2.6,
            opacity: isBlocked ? 0.65 : 0.9,
            dashArray: isRerouted ? '2 9' : isBlocked ? '5 6' : undefined,
            lineCap: 'round',
            className: isRerouted ? 'rm-route-dotted' : undefined,
          }).addTo(routes);
        }
      }

      // 4. Pending AI Detour Preview
      if (pendingProposal && pendingProposal.detourWaypoints.length >= 2) {
        L.polyline(pendingProposal.detourWaypoints, {
          color: '#dbe846',
          weight: 8,
          opacity: 0.52,
          lineCap: 'round',
        }).addTo(routes);

        L.polyline(pendingProposal.detourWaypoints, {
          color: '#0b2cf2',
          weight: 4,
          opacity: 0.98,
          dashArray: '2 9',
          lineCap: 'round',
          className: 'rm-route-dotted',
        }).addTo(routes);
      }

      // 4b. Counterfactual What-If Route Projection Overlay (Non-Mutating Comparison)
      if (projectedWaypoints && projectedWaypoints.length >= 2) {
        L.polyline(projectedWaypoints, {
          color: '#7c3aed',
          weight: 4.5,
          opacity: 0.92,
          dashArray: '8 6',
          lineCap: 'round',
        }).addTo(routes);
      }

      // 4c. Optional Population Density / Unmet Demand / Field Report Layers
      if (enabledLayers?.has('AFFECTED_POPULATION')) {
        for (const camp of camps) {
          L.circle(camp.coords, {
            radius: Math.max(450, camp.population * 0.7),
            color: '#0b2cf2',
            weight: 1.2,
            fillColor: '#0b2cf2',
            fillOpacity: 0.12,
          }).addTo(hazardLayer);
        }
      }

      if (enabledLayers?.has('UNMET_DEMAND')) {
        for (const camp of camps) {
          if (camp.unmetDemand.medicalKits > 0) {
            L.circle(camp.coords, {
              radius: Math.max(350, camp.unmetDemand.medicalKits * 7),
              color: '#e8554e',
              weight: 1.5,
              dashArray: '4 4',
              fillColor: '#e8554e',
              fillOpacity: 0.15,
            }).addTo(hazardLayer);
          }
        }
      }

      if (enabledLayers?.has('OFFLINE_FIELD_REPORTS') && operationalReports) {
        for (const rep of operationalReports) {
          if (rep.verificationStatus === 'REJECTED') continue;
          const repColor =
            rep.verificationStatus === 'VERIFIED'
              ? '#2f8f53'
              : rep.verificationStatus === 'CORROBORATED'
                ? '#0b2cf2'
                : '#d97706';
          const circle = L.circleMarker(rep.coords, {
            radius: 7,
            color: '#ffffff',
            weight: 2,
            fillColor: repColor,
            fillOpacity: 0.95,
          });
          circle.bindPopup(
            createRichMarkerCardElement({
              kicker: `Field Report · ${rep.sourceType}`,
              title: rep.title,
              statusText: rep.verificationStatus,
              statusColor: repColor,
              weather,
              meters: [
                {
                  label: 'Location Accuracy',
                  valueText: `±${rep.locationAccuracyMeters}m`,
                  percent: Math.max(20, 100 - Math.min(80, rep.locationAccuracyMeters)),
                  color: repColor,
                },
                {
                  label: 'Corroborations',
                  valueText: String(rep.corroborationCount),
                  percent: Math.min(100, rep.corroborationCount * 35),
                  color: '#0b2cf2',
                },
              ],
              footerNote:
                rep.verificationStatus === 'UNVERIFIED'
                  ? 'UNVERIFIED field report — not an authoritative government warning.'
                  : `Verified by command · ${rep.organisationId}`,
            }),
          );
          circle.addTo(facilities);
        }
      }

      // 5. Warehouses (Rich Supply Meters + Weather Badge on Hover & Click)
      warehouses.forEach((wh, index) => {
        const ringColor =
          wh.status === 'OFFLINE'
            ? '#e8554e'
            : wh.status === 'LOW_STOCK'
              ? '#e6b835'
              : '#42b862';
        const isSelected =
          selectedEntity?.kind === 'WAREHOUSE' && selectedEntity.id === wh.id;
        const avail = getAvailableStock(wh);

        const meterPct = (val: number, cap: number) =>
          Math.min(100, Math.round((val / Math.max(1, cap)) * 100));
        const meterCol = (pct: number) =>
          wh.status === 'OFFLINE' ? '#949ca3' : pct < 25 ? '#e6b835' : '#0b2cf2';

        const isUnstockedOsm =
          wh.stock.medicalKits === 0 &&
          wh.stock.drinkingWaterL === 0 &&
          wh.stock.foodPacks === 0 &&
          wh.sourceType !== 'OPERATOR_VERIFIED';

        const buildWarehouseCard = () => {
          if (isUnstockedOsm) {
            return createRichMarkerCardElement({
              kicker: `Real Emergency Hub · OSM`,
              title: wh.name,
              statusText: wh.status.replace('_', ' '),
              statusColor: ringColor,
              weather,
              meters: [
                {
                  label: 'Verification',
                  valueText: wh.verificationStatus ?? 'UNVERIFIED',
                  percent: wh.verificationStatus === 'VERIFIED' ? 100 : 40,
                  color: wh.verificationStatus === 'VERIFIED' ? '#2f8f53' : '#d97706',
                },
              ],
              footerNote: `${wh.region} · Register stock in Inventory`,
            });
          }
          const medPct = meterPct(wh.stock.medicalKits, wh.capacity.medicalKits);
          const watPct = meterPct(wh.stock.drinkingWaterL, wh.capacity.drinkingWaterL);
          const foodPct = meterPct(wh.stock.foodPacks, wh.capacity.foodPacks);
          const genPct = meterPct(wh.stock.powerGenerators, wh.capacity.powerGenerators);
          return createRichMarkerCardElement({
            kicker: `Warehouse · ${wh.id}`,
            title: wh.name,
            statusText: wh.status.replace('_', ' '),
            statusColor: ringColor,
            weather,
            meters: [
              {
                label: 'Medical Kits',
                valueText: `${wh.stock.medicalKits} (${avail.medicalKits} free)`,
                percent: medPct,
                color: meterCol(medPct),
              },
              {
                label: 'Drinking Water',
                valueText: `${wh.stock.drinkingWaterL.toLocaleString()} L`,
                percent: watPct,
                color: meterCol(watPct),
              },
              {
                label: 'Food Packs',
                valueText: `${wh.stock.foodPacks.toLocaleString()}`,
                percent: foodPct,
                color: meterCol(foodPct),
              },
              {
                label: 'Generators',
                valueText: `${wh.stock.powerGenerators}/${wh.capacity.powerGenerators}`,
                percent: genPct,
                color: meterCol(genPct),
              },
            ],
            footerNote: `${wh.region} · Click to inspect hub`,
          });
        };

        const marker = L.marker(wh.coords, {
          icon: createFrostedPinIcon(`W${index + 1}`, ringColor, isSelected, 'warehouse'),
        });
        marker.on('click', () => {
          marker.closeTooltip();
          onSelectEntity({ kind: 'WAREHOUSE', id: wh.id });
        });
        attachSmartRichTooltip(marker, buildWarehouseCard(), wh.coords, 18);
        marker.addTo(facilities);
      });

      // 6. Relief Camps (Fulfillment Supply Meters + Weather Badge on Hover & Click)
      camps.forEach((camp, index) => {
        const ringColor =
          camp.priority === 'CRITICAL'
            ? '#e8554e'
            : camp.priority === 'HIGH'
              ? '#e6b835'
              : '#42b862';
        const isSelected =
          selectedEntity?.kind === 'CAMP' && selectedEntity.id === camp.id;

        const fulfillPct = (del: number, req: number) =>
          Math.min(100, Math.round((del / Math.max(1, req)) * 100));

        const isOsmDiscoveredCamp =
          camp.population === 0 &&
          camp.required.medicalKits === 0 &&
          camp.required.drinkingWaterL === 0;

        const buildCampCard = () => {
          if (isOsmDiscoveredCamp) {
            return createRichMarkerCardElement({
              kicker: 'Real Relief Camp · OSM',
              title: camp.name,
              statusText: camp.priority,
              statusColor: ringColor,
              weather,
              meters: [
                {
                  label: 'Verification',
                  valueText: camp.verificationStatus ?? 'UNVERIFIED',
                  percent: camp.verificationStatus === 'VERIFIED' ? 100 : 40,
                  color: camp.verificationStatus === 'VERIFIED' ? '#2f8f53' : '#d97706',
                },
              ],
              footerNote: `${camp.sector} · Click to inspect or dispatch`,
            });
          }
          const medPct = fulfillPct(camp.delivered.medicalKits, camp.required.medicalKits);
          const watPct = fulfillPct(camp.delivered.drinkingWaterL, camp.required.drinkingWaterL);
          const foodPct = fulfillPct(camp.delivered.foodPacks, camp.required.foodPacks);
          const genPct = fulfillPct(camp.delivered.powerGenerators, camp.required.powerGenerators);
          return createRichMarkerCardElement({
            kicker: `Relief Camp · ${camp.population.toLocaleString()} ppl`,
            title: camp.name,
            statusText: camp.priority,
            statusColor: ringColor,
            weather,
            meters: [
              {
                label: 'Medical Met',
                valueText: `${camp.delivered.medicalKits}/${camp.required.medicalKits} (${medPct}%)`,
                percent: medPct,
                color: medPct < 45 ? '#e8554e' : '#42b862',
              },
              {
                label: 'Water Met',
                valueText: `${camp.delivered.drinkingWaterL.toLocaleString()}/${camp.required.drinkingWaterL.toLocaleString()}L`,
                percent: watPct,
                color: watPct < 45 ? '#e6b835' : '#0b2cf2',
              },
              {
                label: 'Food Met',
                valueText: `${camp.delivered.foodPacks}/${camp.required.foodPacks}`,
                percent: foodPct,
                color: '#0b2cf2',
              },
              {
                label: 'Generators',
                valueText: `${camp.delivered.powerGenerators}/${camp.required.powerGenerators}`,
                percent: genPct,
                color: '#42b862',
              },
            ],
            footerNote: `${camp.sector} · Unmet med: ${camp.unmetDemand.medicalKits} kits`,
          });
        };

        const marker = L.marker(camp.coords, {
          icon: createFrostedPinIcon(`C${index + 1}`, ringColor, isSelected, 'camp'),
        });
        marker.on('click', () => {
          marker.closeTooltip();
          onSelectEntity({ kind: 'CAMP', id: camp.id });
        });
        attachSmartRichTooltip(marker, buildCampCard(), camp.coords, 18);
        marker.addTo(facilities);
      });

      // 7. Animated Supply Fleet Trucks (Route Progress & Payload Meters + Weather Badge)
      for (const tr of trucks) {
        const ringColor =
          tr.status === 'BLOCKED'
            ? '#e8554e'
            : tr.status === 'REROUTED'
              ? '#0b2cf2'
              : '#42b862';
        const isSelected =
          selectedEntity?.kind === 'TRUCK' && selectedEntity.id === tr.id;
        const coords =
          tr.routeWaypoints.length >= 2
            ? interpolateAlongPolyline(tr.routeWaypoints, progressRef.current[tr.id] ?? tr.progress)
            : tr.currentCoords;

        const dest = camps.find((c) => c.id === tr.destinationCampId);

        const buildTruckCard = () => {
          const progPct = Math.round((progressRef.current[tr.id] ?? tr.progress) * 100);
          return createRichMarkerCardElement({
            kicker: `${tr.registrationLabel} · ${tr.id}`,
            title: tr.callsign,
            statusText: tr.status.replace('_', ' '),
            statusColor: ringColor,
            weather,
            meters: [
              {
                label: 'Corridor Progress',
                valueText: tr.status === 'DELIVERED' ? '100% Arrived' : `${progPct}% · ETA ${tr.etaMinutes}m`,
                percent: tr.status === 'DELIVERED' ? 100 : progPct,
                color: ringColor,
              },
              {
                label: 'Medical Payload',
                valueText: `${tr.cargo.medicalKits} kits`,
                percent: Math.min(100, Math.round((tr.cargo.medicalKits / 150) * 100)),
                color: '#0b2cf2',
              },
              {
                label: 'Water & Food',
                valueText: `${tr.cargo.drinkingWaterL.toLocaleString()}L · ${tr.cargo.foodPacks}p`,
                percent: Math.min(100, Math.round((tr.cargo.drinkingWaterL / 3000) * 100)),
                color: '#42b862',
              },
            ],
            footerNote: `Dest: ${dest?.name ?? tr.destinationCampId} · ${formatCargoSummary(tr.cargo)}`,
          });
        };

        const marker = L.marker(coords, {
          icon: createFrostedPinIcon(tr.id.replace('TRK-', 'T'), ringColor, isSelected, 'truck'),
          zIndexOffset: 350,
        });
        marker.on('click', () => {
          marker.closeTooltip();
          onSelectEntity({ kind: 'TRUCK', id: tr.id });
        });
        attachSmartRichTooltip(marker, buildTruckCard(), coords, 18);
        marker.addTo(truckLayer);
        truckMarkersRef.current.set(tr.id, marker);
      }

      // 8. Real OSRM Road-Network Route Overlay
      if (liveOsrmRoute && liveOsrmRoute.waypoints.length >= 2) {
        const isLiveOsrm = liveOsrmRoute.status === 'OSRM_LIVE';
        L.polyline(liveOsrmRoute.waypoints, {
          color: isLiveOsrm ? '#0b2cf2' : '#d97706',
          weight: 5,
          opacity: 0.92,
          dashArray: isLiveOsrm ? undefined : '8 6',
          lineCap: 'round',
        })
          .bindTooltip(
            `${liveOsrmRoute.roadSummary} · ${liveOsrmRoute.distanceKm} km · ETA ${liveOsrmRoute.etaMinutes}m (${liveOsrmRoute.provider})`,
          )
          .addTo(routes);
      }

      // 9. Real Discovered Emergency Facilities (OpenStreetMap Overpass + Operator Verified)
      const renderedEntityIds = new Set<string>([
        ...warehouses.map((w) => w.id),
        ...camps.map((c) => c.id),
      ]);
      if (discoveredFacilities && discoveredFacilities.length > 0) {
        for (const fac of discoveredFacilities) {
          if (renderedEntityIds.has(fac.id)) continue;
          const isVerified = fac.source === 'FIRESTORE_VERIFIED';
          const isCampLike = fac.facilityType === 'SHELTER' || fac.facilityType === 'DISASTER_OFFICE';
          const color =
            fac.facilityType === 'HOSPITAL' || fac.facilityType === 'CLINIC'
              ? '#0b2cf2'
              : fac.facilityType === 'FIRE_STATION'
                ? '#ea580c'
                : fac.facilityType === 'POLICE_STATION'
                  ? '#1e293b'
                  : '#16a34a';

          const marker = L.circleMarker(fac.coords, {
            radius: isVerified ? 8.5 : isCampLike ? 7.5 : 6.5,
            color: '#ffffff',
            weight: isVerified ? 2.5 : 1.8,
            fillColor: color,
            fillOpacity: isVerified ? 0.95 : 0.82,
          });

          const card = createRichMarkerCardElement({
            kicker: `${fac.facilityType.replace('_', ' ')} · ${isVerified ? 'VERIFIED' : 'OSM OVERPASS'}`,
            title: fac.name,
            statusText: fac.operationalStatus,
            statusColor: isVerified ? '#2f8f53' : '#6c7278',
            weather,
            meters: [
              {
                label: 'Verification',
                valueText: fac.verificationStatus,
                percent: isVerified ? 100 : 35,
                color: isVerified ? '#2f8f53' : '#d97706',
              },
            ],
            footerNote: `${fac.address} · Click to verify or activate`,
          });

          attachSmartRichTooltip(marker, card, fac.coords, 14);
          marker.on('click', () => {
            marker.closeTooltip();
            onSelectFacility?.(fac);
          });
          marker.addTo(facilities);
        }
      }

      // 10. Real-Time Field Driver SOS Incidents from Firestore
      if (liveIncidents && liveIncidents.length > 0) {
        for (const inc of liveIncidents) {
          if (inc.status === 'RESOLVED' || inc.status === 'CANCELLED') continue;
          const incCoords: LatLngTuple = [inc.latitude, inc.longitude];
          const marker = L.circleMarker(incCoords, {
            radius: 10,
            color: '#ffffff',
            weight: 2.5,
            fillColor: '#dc2626',
            fillOpacity: 0.95,
          });
          const card = createRichMarkerCardElement({
            kicker: `LIVE DRIVER SOS · ${inc.locationSource}`,
            title: inc.incidentType.replace('_', ' '),
            statusText: inc.isPending ? 'PENDING SYNC' : inc.status,
            statusColor: '#dc2626',
            weather,
            meters: [
              {
                label: 'Verification',
                valueText: inc.verification,
                percent: inc.verification === 'VERIFIED' ? 100 : 40,
                color: '#dc2626',
              },
            ],
            footerNote: inc.note,
          });
          attachSmartRichTooltip(marker, card, incCoords, 14);
          marker.on('click', () => {
            marker.closeTooltip();
            onSelectIncident?.(inc);
          });
          marker.addTo(truckLayer);
        }
      }

      // 11. Live GDACS Regional Disaster Alerts
      if (liveAlerts && liveAlerts.length > 0) {
        for (const alert of liveAlerts) {
          if (!alert.coords) continue;
          const color =
            alert.severity === 'CRITICAL'
              ? '#dc2626'
              : alert.severity === 'SEVERE'
                ? '#ea580c'
                : '#d97706';
          L.circle(alert.coords, {
            radius: 18_000,
            color,
            weight: 2,
            dashArray: '6 4',
            fillColor: color,
            fillOpacity: 0.14,
          })
            .bindTooltip(
              `${alert.provider} ${alert.eventType}: ${alert.title} (${alert.severity})`,
            )
            .addTo(hazardLayer);
        }
      }
      // 12. Live Operator / Driver GPS Beacon & Accuracy Ring
      if (
        liveGpsFix &&
        (liveGpsFix.source === 'DEVICE_GPS' || liveGpsFix.source === 'MANUAL_PIN')
      ) {
        const gpsCoords: LatLngTuple = [liveGpsFix.latitude, liveGpsFix.longitude];
        if (liveGpsFix.accuracyMeters && liveGpsFix.accuracyMeters > 0) {
          L.circle(gpsCoords, {
            radius: Math.min(Math.max(liveGpsFix.accuracyMeters, 25), 2500),
            color: '#0b2cf2',
            weight: 1.5,
            fillColor: '#0b2cf2',
            fillOpacity: 0.12,
          }).addTo(truckLayer);
        }

        const gpsEl = document.createElement('div');
        gpsEl.style.position = 'relative';
        gpsEl.style.width = '20px';
        gpsEl.style.height = '20px';
        gpsEl.style.display = 'flex';
        gpsEl.style.alignItems = 'center';
        gpsEl.style.justifyContent = 'center';

        const halo = document.createElement('span');
        halo.style.position = 'absolute';
        halo.style.inset = '-4px';
        halo.style.borderRadius = '999px';
        halo.style.background = 'rgba(11, 44, 242, 0.28)';
        halo.style.animation = 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite';
        gpsEl.appendChild(halo);

        const dot = document.createElement('span');
        dot.style.position = 'relative';
        dot.style.width = '14px';
        dot.style.height = '14px';
        dot.style.borderRadius = '999px';
        dot.style.background = '#0b2cf2';
        dot.style.border = '3px solid #ffffff';
        dot.style.boxShadow = '0 3px 10px rgba(11, 44, 242, 0.5)';
        gpsEl.appendChild(dot);

        const gpsCard = createRichMarkerCardElement({
          kicker: `LIVE GPS · ${liveGpsFix.source.replace(/_/g, ' ')}`,
          title: liveGpsFix.placeName,
          statusText: liveGpsFix.accuracyMeters ? `±${liveGpsFix.accuracyMeters}m` : 'PINNED',
          statusColor: '#0b2cf2',
          weather,
          meters: [
            {
              label: 'Signal Precision',
              valueText: liveGpsFix.accuracyMeters
                ? `±${liveGpsFix.accuracyMeters}m`
                : 'Manual Pin',
              percent: liveGpsFix.accuracyMeters
                ? Math.max(15, 100 - Math.min(85, Math.round(liveGpsFix.accuracyMeters / 3)))
                : 90,
              color: '#0b2cf2',
            },
          ],
          footerNote: `${liveGpsFix.latitude.toFixed(5)}, ${liveGpsFix.longitude.toFixed(5)} · Updated ${new Date(liveGpsFix.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
        });

        const gpsMarker = L.marker(gpsCoords, {
          icon: L.divIcon({
            html: gpsEl,
            className: '',
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          }),
          zIndexOffset: 500,
        });
        attachSmartRichTooltip(gpsMarker, gpsCard, gpsCoords, 14);
        gpsMarker.bindPopup(gpsCard, safePopupOptions);
        gpsMarker.addTo(truckLayer);
      }

      // 13. Worldwide Multi-Source Disasters (USGS, NASA EONET, GDACS, WMO SWIC, UN OCHA ReliefWeb)
      if (globalDisasters && globalDisasters.length > 0) {
        const categoryColorMap: Record<DisasterCategory, string> = {
          earthquake: '#f59e0b',
          wildfire: '#f97316',
          storm: '#0284c7',
          flood: '#2563eb',
          volcano: '#e11d48',
          tsunami: '#0891b2',
          drought: '#ca8a04',
          other: '#64748b',
        };

        const buildGlobalDisasterPopup = (
          feature: GlobalDisasterFeature,
          primaryLatLng: LatLngTuple,
        ): HTMLElement => {
          const props = feature.properties;
          const color = categoryColorMap[props.category] || '#dc2626';
          const root = createRichMarkerCardElement({
            kicker: `${props.source} · ${props.country.toUpperCase()}`,
            title: props.title,
            statusText: props.severity.toUpperCase(),
            statusColor:
              props.severity === 'critical'
                ? '#dc2626'
                : props.severity === 'high'
                  ? '#ea580c'
                  : color,
            weather,
            meters: [
              {
                label: props.magnitudeOrLevel ? 'Magnitude / Scale' : 'Alert Severity',
                valueText: props.magnitudeOrLevel || props.severity.toUpperCase(),
                percent:
                  props.severity === 'critical'
                    ? 98
                    : props.severity === 'high'
                      ? 78
                      : props.severity === 'moderate'
                        ? 55
                        : 32,
                color,
              },
              {
                label: 'Coordinates (WGS-84)',
                valueText: `${primaryLatLng[0].toFixed(3)}, ${primaryLatLng[1].toFixed(3)}`,
                percent: 100,
                color: '#0b2cf2',
              },
            ],
            footerNote: `UTC: ${new Date(props.timestamp).toISOString().replace('T', ' ').slice(0, 16)}Z`,
          });

          const actionsRow = document.createElement('div');
          actionsRow.style.display = 'flex';
          actionsRow.style.alignItems = 'center';
          actionsRow.style.justifyContent = 'space-between';
          actionsRow.style.gap = '6px';
          actionsRow.style.marginTop = '8px';

          const safeReportUrl = sanitizeExternalUrl(props.url);
          if (safeReportUrl) {
            const link = document.createElement('a');
            link.href = safeReportUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = 'Official Bulletin ↗';
            link.style.fontSize = '10px';
            link.style.fontWeight = '600';
            link.style.color = '#0b2cf2';
            link.style.textDecoration = 'underline';
            actionsRow.appendChild(link);
          }

          if (onInspectDisasterArea) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Scan Nearby Shelters';
            btn.style.fontSize = '10px';
            btn.style.fontWeight = '600';
            btn.style.padding = '3px 7px';
            btn.style.borderRadius = '6px';
            btn.style.border = '1px solid rgba(11, 44, 242, 0.35)';
            btn.style.background = 'rgba(11, 44, 242, 0.1)';
            btn.style.color = '#0b2cf2';
            btn.style.cursor = 'pointer';
            btn.addEventListener('click', () => onInspectDisasterArea(primaryLatLng));
            actionsRow.appendChild(btn);
          }

          root.appendChild(actionsRow);
          return root;
        };

        for (const feature of globalDisasters) {
          const cat = feature.properties.category;
          if (enabledDisasterCategories && enabledDisasterCategories[cat] === false) {
            continue;
          }
          const color = categoryColorMap[cat] || '#dc2626';
          const geom = feature.geometry;

          if (geom.type === 'Point') {
            const [lng, lat] = geom.coordinates;
            const coords: LatLngTuple = [lat, lng];
            const radiusPx =
              feature.properties.severity === 'critical'
                ? 9
                : feature.properties.severity === 'high'
                  ? 7.5
                  : 6;
            const marker = L.circleMarker(coords, {
              radius: radiusPx,
              color: '#ffffff',
              weight: 2,
              fillColor: color,
              fillOpacity: 0.9,
            });
            const popupEl = buildGlobalDisasterPopup(feature, coords);
            marker.bindPopup(popupEl, safePopupOptions);
            marker.bindTooltip(
              `${feature.properties.source} · ${feature.properties.title} (${feature.properties.severity.toUpperCase()})`,
            );
            marker.addTo(hazardLayer);

            if (
              feature.properties.severity === 'critical' ||
              feature.properties.severity === 'high'
            ) {
              const dangerMeters = (feature.properties.affectedRadiusKm ?? 15) * 1000;
              L.circle(coords, {
                radius: dangerMeters,
                color,
                weight: 1.4,
                dashArray: '5 5',
                fillColor: color,
                fillOpacity: 0.08,
              }).addTo(hazardLayer);
            }
          } else if (geom.type === 'Polygon') {
            const ring = geom.coordinates[0];
            if (Array.isArray(ring) && ring.length >= 3) {
              const latLngs: LatLngTuple[] = ring.map(([lng, lat]) => [lat, lng]);
              const poly = L.polygon(latLngs, {
                color,
                weight: 2,
                dashArray: '5 4',
                fillColor: color,
                fillOpacity: 0.18,
              });
              poly.bindPopup(buildGlobalDisasterPopup(feature, latLngs[0]), safePopupOptions);
              poly.addTo(hazardLayer);
            }
          } else if (geom.type === 'MultiPolygon') {
            for (const polyCoords of geom.coordinates) {
              const ring = polyCoords[0];
              if (Array.isArray(ring) && ring.length >= 3) {
                const latLngs: LatLngTuple[] = ring.map(([lng, lat]) => [lat, lng]);
                const poly = L.polygon(latLngs, {
                  color,
                  weight: 2,
                  dashArray: '5 4',
                  fillColor: color,
                  fillOpacity: 0.18,
                });
                poly.bindPopup(buildGlobalDisasterPopup(feature, latLngs[0]), safePopupOptions);
                poly.addTo(hazardLayer);
              }
            }
          }
        }
      }

      // 14. Global OpenStreetMap Overpass Shelters, Refugee Sites & Emergency Hospitals (24h Grid Cache)
      if (globalShelters && globalShelters.length > 0) {
        for (const sh of globalShelters) {
          const isHospital = sh.properties.category === 'hospital';
          if (isHospital && !showOsmHospitals) continue;
          if (!isHospital && !showOsmShelters) continue;

          const [lng, lat] = sh.geometry.coordinates;
          const coords: LatLngTuple = [lat, lng];
          const fillColor = isHospital ? '#e11d48' : '#10b981';

          const marker = L.circleMarker(coords, {
            radius: isHospital ? 6.5 : 7.5,
            color: '#ffffff',
            weight: 2,
            fillColor,
            fillOpacity: 0.92,
          });

          const popupRoot = createRichMarkerCardElement({
            kicker: `OSM OVERPASS · ${sh.properties.category.replace(/_/g, ' ').toUpperCase()}`,
            title: sh.properties.name,
            statusText: isHospital ? 'MEDICAL' : 'SAFE SHELTER',
            statusColor: fillColor,
            weather,
            meters: [
              {
                label: 'Coordinates',
                valueText: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
                percent: 100,
                color: fillColor,
              },
            ],
            footerNote: sh.properties.address || `OSM ID: ${sh.properties.osmId}`,
          });

          if (onRouteToSafeCoords) {
            const routeBtn = document.createElement('button');
            routeBtn.type = 'button';
            routeBtn.textContent = 'Calculate OSRM Evacuation Route Here';
            routeBtn.style.marginTop = '8px';
            routeBtn.style.width = '100%';
            routeBtn.style.padding = '5px 8px';
            routeBtn.style.borderRadius = '8px';
            routeBtn.style.border = '1px solid rgba(16, 185, 129, 0.45)';
            routeBtn.style.background = 'rgba(16, 185, 129, 0.14)';
            routeBtn.style.color = '#065f46';
            routeBtn.style.fontSize = '10.5px';
            routeBtn.style.fontWeight = '700';
            routeBtn.style.cursor = 'pointer';
            routeBtn.addEventListener('click', () =>
              onRouteToSafeCoords(coords, sh.properties.name),
            );
            popupRoot.appendChild(routeBtn);
          }

          marker.bindPopup(popupRoot, safePopupOptions);
          marker.bindTooltip(`${sh.properties.name} (${sh.properties.category.replace(/_/g, ' ')})`);
          marker.addTo(facilities);
        }
      }

      // 15. Global Crowdsourced / Volunteer Live Relief Camps (/api/camps)
      if (showVolunteerCamps && volunteerCamps && volunteerCamps.length > 0) {
        for (const vc of volunteerCamps) {
          const statusColor =
            vc.capacityStatus === 'open'
              ? '#10b981'
              : vc.capacityStatus === 'urgent_needs'
                ? '#f59e0b'
                : '#ef4444';

          const marker = L.circleMarker(vc.coordinates, {
            radius: 9,
            color: '#ffffff',
            weight: 2.5,
            fillColor: statusColor,
            fillOpacity: 0.96,
          });

          const activeSupplies = [
            vc.supplies.water ? 'Water' : null,
            vc.supplies.food ? 'Food' : null,
            vc.supplies.medical ? 'Medical' : null,
            vc.supplies.power ? 'Power' : null,
          ]
            .filter(Boolean)
            .join(' · ');

          const popupRoot = createRichMarkerCardElement({
            kicker: `VOLUNTEER CAMP · ${vc.country.toUpperCase()}`,
            title: vc.name,
            statusText: vc.capacityStatus.replace('_', ' ').toUpperCase(),
            statusColor,
            weather,
            meters: [
              {
                label: 'Available Supplies',
                valueText: activeSupplies || 'Shelter Only',
                percent: Math.max(25, activeSupplies.split('·').filter(Boolean).length * 25),
                color: '#0b2cf2',
              },
              {
                label: 'Community Verification',
                valueText: `${vc.upvotes} upvotes (${vc.verifiedByCommunity ? 'VERIFIED' : 'ACTIVE'})`,
                percent: Math.min(100, vc.upvotes * 34),
                color: vc.verifiedByCommunity ? '#10b981' : '#f59e0b',
              },
            ],
            footerNote: vc.contactOrNote
              ? `${vc.region} · ${vc.contactOrNote}`
              : `${vc.region} · Reported by ${vc.reportedBy}`,
          });

          const btnRow = document.createElement('div');
          btnRow.style.display = 'flex';
          btnRow.style.gap = '6px';
          btnRow.style.marginTop = '8px';

          if (onUpvoteVolunteerCamp) {
            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.textContent = `+1 Verify (${vc.upvotes})`;
            upBtn.style.flex = '1';
            upBtn.style.padding = '5px 7px';
            upBtn.style.borderRadius = '8px';
            upBtn.style.border = '1px solid rgba(245, 158, 11, 0.45)';
            upBtn.style.background = 'rgba(245, 158, 11, 0.14)';
            upBtn.style.color = '#92400e';
            upBtn.style.fontSize = '10px';
            upBtn.style.fontWeight = '700';
            upBtn.style.cursor = 'pointer';
            upBtn.addEventListener('click', () => onUpvoteVolunteerCamp(vc.id));
            btnRow.appendChild(upBtn);
          }

          if (onRouteToSafeCoords) {
            const routeBtn = document.createElement('button');
            routeBtn.type = 'button';
            routeBtn.textContent = 'OSRM Route Here';
            routeBtn.style.flex = '1';
            routeBtn.style.padding = '5px 7px';
            routeBtn.style.borderRadius = '8px';
            routeBtn.style.border = '1px solid rgba(16, 185, 129, 0.45)';
            routeBtn.style.background = 'rgba(16, 185, 129, 0.14)';
            routeBtn.style.color = '#065f46';
            routeBtn.style.fontSize = '10px';
            routeBtn.style.fontWeight = '700';
            routeBtn.style.cursor = 'pointer';
            routeBtn.addEventListener('click', () =>
              onRouteToSafeCoords(vc.coordinates, vc.name),
            );
            btnRow.appendChild(routeBtn);
          }

          popupRoot.appendChild(btnRow);
          marker.bindPopup(popupRoot, safePopupOptions);
          marker.bindTooltip(`Volunteer Camp: ${vc.name} (${vc.upvotes} verified)`);
          marker.addTo(facilities);
        }
      }
    }, [
      warehouses,
      camps,
      trucks,
      roadSegments,
      hazards,
      weather,
      pendingProposal,
      selectedEntity,
      lowBandwidth,
      showRoadGraph,
      enabledLayers,
      operationalReports,
      projectedWaypoints,
      discoveredFacilities,
      liveIncidents,
      liveAlerts,
      liveOsrmRoute,
      liveGpsFix,
      globalDisasters,
      enabledDisasterCategories,
      globalShelters,
      showOsmShelters,
      showOsmHospitals,
      volunteerCamps,
      showVolunteerCamps,
      onSelectEntity,
      onSelectFacility,
      onSelectIncident,
      onRouteToSafeCoords,
      onUpvoteVolunteerCamp,
      onInspectDisasterArea,
    ]);

    // Smooth Fleet Animation Loop
    useEffect(() => {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) return;

      let rafId = 0;
      let lastTime = performance.now();
      let lastSvgSync = 0;

      const tick = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.2);
        lastTime = now;
        const updatedCoords: Record<string, LatLngTuple> = {};

        for (const tr of trucks) {
          if (
            (tr.status === 'EN_ROUTE' || tr.status === 'REROUTED') &&
            tr.routeWaypoints.length >= 2
          ) {
            const speedFactor = tr.status === 'REROUTED' ? 0.032 : 0.014;
            const current = progressRef.current[tr.id] ?? tr.progress;
            let next = current + dt * speedFactor;

            if (next >= 1) {
              if (tr.status === 'REROUTED' && !deliveredNotifiedRef.current.has(tr.id)) {
                deliveredNotifiedRef.current.add(tr.id);
                next = 1;
                onTruckDelivered(tr.id);
              } else {
                next = 0.05;
              }
            }

            progressRef.current[tr.id] = next;
            const pt = interpolateAlongPolyline(tr.routeWaypoints, next);
            updatedCoords[tr.id] = pt;

            const marker = truckMarkersRef.current.get(tr.id);
            if (marker) marker.setLatLng(pt);
          }
        }

        if (lowBandwidth && now - lastSvgSync > 140) {
          lastSvgSync = now;
          setSvgTruckCoords(updatedCoords);
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [trucks, lowBandwidth, onTruckDelivered]);

    return (
      <div
        className={`fixed inset-0 w-screen h-screen overflow-hidden z-0 ${
          tileStyle === 'OSM' ? 'rm-osm-tile-pane' : ''
        }`}
        aria-label="OpenStreetMap Live Emergency Response Map"
      >
        <div className={`w-full h-full ${is3D ? 'rm-map-3d-tilt' : 'rm-map-flat'}`}>
          {lowBandwidth ? (
            <LowBandwidthVectorMap
              warehouses={warehouses}
              camps={camps}
              trucks={trucks}
              roadSegments={roadSegments}
              hazards={hazards}
              weather={weather}
              pendingProposal={pendingProposal}
              animatedCoords={svgTruckCoords}
              onSelectEntity={onSelectEntity}
            />
          ) : (
            <div ref={mapContainerRef} className="w-full h-full" />
          )}
        </div>
      </div>
    );
  },
);

CommandMap.displayName = 'CommandMap';
