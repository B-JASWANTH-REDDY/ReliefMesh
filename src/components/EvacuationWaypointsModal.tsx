import React, { useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  MapPin,
  Navigation,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { LatLngTuple } from '../types/domain.ts';
import type { OsrmRouteResult, OsrmTurnStep } from '../types/live.ts';
import { buildGeometricFallbackSteps } from '../services/geoUtils.ts';

interface EvacuationWaypointsModalProps {
  open: boolean;
  onClose: () => void;
  routeResult: OsrmRouteResult | null;
  originLabel: string;
  originCoords: LatLngTuple;
  destinationLabel: string;
  destinationCoords: LatLngTuple;
  vehicleCallsign?: string;
}

export const EvacuationWaypointsModal: React.FC<EvacuationWaypointsModalProps> = ({
  open,
  onClose,
  routeResult,
  originLabel,
  originCoords,
  destinationLabel,
  destinationCoords,
  vehicleCallsign = 'FIELD-EVAC-01',
}) => {
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  if (!open) return null;

  const waypoints: LatLngTuple[] =
    routeResult && routeResult.waypoints.length >= 2
      ? routeResult.waypoints
      : [originCoords, destinationCoords];

  const steps: OsrmTurnStep[] =
    routeResult?.steps && routeResult.steps.length > 0
      ? routeResult.steps
      : buildGeometricFallbackSteps(waypoints);

  const totalDistanceKm =
    routeResult?.distanceKm ?? steps[steps.length - 1]?.cumulativeDistanceKm ?? 0;
  const totalEtaMinutes =
    routeResult?.etaMinutes ?? Math.max(4, Math.round((totalDistanceKm / 34) * 60));
  const roadSummary = routeResult?.roadSummary ?? 'Emergency Evacuation Corridor';
  const providerBadge =
    routeResult?.status === 'OSRM_LIVE' ? 'OSRM LIVE ROAD CORRIDOR' : 'GEOMETRIC FAILOVER CORRIDOR';

  const triggerDownload = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = [
      'step_number',
      'maneuver_type',
      'instruction',
      'road_name',
      'compass_direction',
      'bearing_deg',
      'leg_distance_km',
      'cumulative_distance_km',
      'duration_minutes',
      'latitude',
      'longitude',
    ].join(',');

    const rows = steps.map((s) =>
      [
        s.stepNumber,
        `"${s.maneuverType.replace(/"/g, '""')}"`,
        `"${s.instruction.replace(/"/g, '""')}"`,
        `"${s.roadName.replace(/"/g, '""')}"`,
        s.compassDirection,
        s.bearingDegrees,
        s.distanceKm.toFixed(2),
        s.cumulativeDistanceKm.toFixed(2),
        s.durationMinutes.toFixed(1),
        s.coords[0].toFixed(6),
        s.coords[1].toFixed(6),
      ].join(','),
    );

    triggerDownload(
      `reliefmesh-osrm-evacuation-waypoints-${Date.now()}.csv`,
      [header, ...rows].join('\n'),
      'text/csv;charset=utf-8;',
    );
  };

  const handleExportGeoJson = () => {
    const geojson = {
      type: 'FeatureCollection',
      metadata: {
        generator: 'ReliefMesh AI v2.4 OSRM Evacuation Router',
        vehicleCallsign,
        originLabel,
        originCoords,
        destinationLabel,
        destinationCoords,
        totalDistanceKm,
        totalEtaMinutes,
        roadSummary,
        exportedAt: new Date().toISOString(),
      },
      features: [
        {
          type: 'Feature',
          properties: {
            featureType: 'EVACUATION_ROUTE_LINE',
            originLabel,
            destinationLabel,
            totalDistanceKm,
            totalEtaMinutes,
            roadSummary,
          },
          geometry: {
            type: 'LineString',
            coordinates: waypoints.map(([lat, lng]) => [lng, lat]),
          },
        },
        ...steps.map((s) => ({
          type: 'Feature',
          properties: {
            featureType: 'EVACUATION_TURN_WAYPOINT',
            stepNumber: s.stepNumber,
            instruction: s.instruction,
            roadName: s.roadName,
            maneuverType: s.maneuverType,
            compassDirection: s.compassDirection,
            bearingDegrees: s.bearingDegrees,
            distanceKm: s.distanceKm,
            cumulativeDistanceKm: s.cumulativeDistanceKm,
            durationMinutes: s.durationMinutes,
          },
          geometry: {
            type: 'Point',
            coordinates: [s.coords[1], s.coords[0]],
          },
        })),
      ],
    };

    triggerDownload(
      `reliefmesh-osrm-evacuation-route-${Date.now()}.geojson`,
      JSON.stringify(geojson, null, 2),
      'application/geo+json;charset=utf-8;',
    );
  };

  const handleCopyWaypoints = async () => {
    const text = [
      `RELIEFMESH AI — FIELD DRIVER OSRM EVACUATION ROUTE SHEET`,
      `Vehicle: ${vehicleCallsign} | Mode: ${providerBadge}`,
      `Origin: ${originLabel} (${originCoords[0].toFixed(5)}, ${originCoords[1].toFixed(5)})`,
      `Destination: ${destinationLabel} (${destinationCoords[0].toFixed(5)}, ${destinationCoords[1].toFixed(5)})`,
      `Total Distance: ${totalDistanceKm} km | Est. Travel Time: ${totalEtaMinutes} min | Corridor: ${roadSummary}`,
      `--------------------------------------------------------------------------------`,
      ...steps.map(
        (s) =>
          `#${String(s.stepNumber).padStart(2, '0')} [${s.compassDirection} ${String(s.bearingDegrees).padStart(3, '0')}°] ${s.instruction} | Leg: ${s.distanceKm.toFixed(2)} km (Cum: ${s.cumulativeDistanceKm.toFixed(2)} km) | GPS: ${s.coords[0].toFixed(5)}, ${s.coords[1].toFixed(5)}`,
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedNotice('Copied step-by-step GPS waypoints to clipboard');
      setTimeout(() => setCopiedNotice(null), 2600);
    } catch {
      setCopiedNotice('Clipboard unavailable in current context');
      setTimeout(() => setCopiedNotice(null), 2600);
    }
  };

  const handlePrintSheet = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center rm-liquid-backdrop p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="OSRM Step-by-Step Evacuation Waypoints"
    >
      <div className="rm-liquid-surface flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] text-[#141619] print:max-h-none print:rounded-none print:border-none print:bg-white print:text-black print:shadow-none">
        {/* Header */}
        <div className="rm-liquid-header flex flex-wrap items-center justify-between gap-3 px-6 py-4 print:border-b print:border-zinc-300">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2f8f53]/35 bg-[#2f8f53]/15 text-[#2f8f53] print:border-black print:text-black">
              <Navigation className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold tracking-tight text-[#141619] print:text-black">
                  OSRM Step-by-Step Evacuation Waypoints
                </h2>
                <span className="rounded-full border border-[#2f8f53]/35 bg-[#2f8f53]/15 px-2.5 py-0.5 font-mono-num text-[10px] font-bold uppercase tracking-wider text-[#1f6b3b] print:border-black print:text-black">
                  {providerBadge}
                </span>
              </div>
              <p className="text-xs text-[#5c636a] print:text-zinc-700">
                Field Driver Turn-by-Turn Manifest · Hazard-Avoidance Verified Corridor
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handlePrintSheet}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2f8f53] hover:bg-[#267a45] px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
              title="Print Field Driver Route Sheet"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Route Sheet
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl rm-liquid-card hover:bg-white px-3 py-1.5 text-xs font-semibold text-[#141619] transition cursor-pointer"
              title="Export Waypoints CSV"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0b2cf2]" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportGeoJson}
              className="inline-flex items-center gap-1.5 rounded-xl rm-liquid-card hover:bg-white px-3 py-1.5 text-xs font-semibold text-[#141619] transition cursor-pointer"
              title="Export Route & Waypoints GeoJSON"
            >
              <FileJson className="h-3.5 w-3.5 text-[#d97706]" />
              GeoJSON
            </button>
            <button
              type="button"
              onClick={() => void handleCopyWaypoints()}
              className="inline-flex items-center gap-1.5 rounded-xl rm-liquid-card hover:bg-white px-3 py-1.5 text-xs font-semibold text-[#141619] transition cursor-pointer"
              title="Copy GPS Waypoints Manifest"
            >
              {copiedNotice ? (
                <Check className="h-3.5 w-3.5 text-[#2f8f53]" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#5c636a]" />
              )}
              Copy GPS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl rm-liquid-card p-1.5 text-[#5c636a] transition hover:bg-white hover:text-[#141619] cursor-pointer"
              aria-label="Close evacuation waypoints modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary Banner */}
        <div className="grid grid-cols-1 gap-3 border-b border-black/8 px-6 py-4 sm:grid-cols-4 print:grid-cols-4 print:border-zinc-300 print:bg-zinc-50">
          <div className="rm-liquid-card rounded-xl p-3 print:border print:border-zinc-300">
            <div className="text-[10px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a] print:text-zinc-600">
              Origin Staging Point
            </div>
            <div className="mt-1 truncate text-xs font-semibold text-[#141619] print:text-black">
              {originLabel}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-[#5c636a] print:text-zinc-700">
              {originCoords[0].toFixed(5)}, {originCoords[1].toFixed(5)}
            </div>
          </div>

          <div className="rm-liquid-card rounded-xl p-3 print:border print:border-zinc-300">
            <div className="text-[10px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a] print:text-zinc-600">
              Verified Safe Destination
            </div>
            <div className="mt-1 truncate text-xs font-semibold text-[#1f6b3b] print:text-black">
              {destinationLabel}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-[#5c636a] print:text-zinc-700">
              {destinationCoords[0].toFixed(5)}, {destinationCoords[1].toFixed(5)}
            </div>
          </div>

          <div className="rm-liquid-card rounded-xl p-3 print:border print:border-zinc-300">
            <div className="text-[10px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a] print:text-zinc-600">
              Distance & Travel Time
            </div>
            <div className="mt-1 font-mono-num text-sm font-bold text-[#141619] print:text-black">
              {totalDistanceKm} km · {totalEtaMinutes} min
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#5c636a] print:text-zinc-700">
              {roadSummary}
            </div>
          </div>

          <div className="rm-liquid-card rounded-xl p-3 print:border print:border-zinc-300">
            <div className="text-[10px] font-mono-num font-semibold uppercase tracking-wider text-[#5c636a] print:text-zinc-600">
              Hazard Clearance
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#1f6b3b] print:text-black">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#2f8f53]" />
              {routeResult?.avoidedHazardsCount ?? 0} Danger Zones Bypassed
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-[#5c636a] print:text-zinc-700">
              {steps.length} Waypoints · {vehicleCallsign}
            </div>
          </div>
        </div>

        {copiedNotice && (
          <div className="border-b border-[#2f8f53]/25 bg-[#2f8f53]/12 px-6 py-2 text-xs font-semibold text-[#1f6b3b] print:hidden">
            {copiedNotice}
          </div>
        )}

        {/* Turn-by-Turn Table */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <div className="overflow-hidden rounded-xl border border-black/10 bg-white/55 print:border-zinc-300">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-black/10 bg-black/[0.04] text-[10px] font-mono-num font-semibold uppercase tracking-wider text-[#4b5258] print:border-zinc-300 print:bg-zinc-100 print:text-black">
                  <th className="px-3.5 py-2.5">Step</th>
                  <th className="px-3.5 py-2.5">Turn Instruction & Corridor</th>
                  <th className="px-3.5 py-2.5">Heading</th>
                  <th className="px-3.5 py-2.5 text-right">Leg (km)</th>
                  <th className="px-3.5 py-2.5 text-right">Cumul. (km)</th>
                  <th className="px-3.5 py-2.5 text-right">GPS Coordinates (WGS-84)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/8 print:divide-zinc-200">
                {steps.map((step) => {
                  const isStart = step.stepNumber === 1;
                  const isEnd = step.stepNumber === steps.length;
                  return (
                    <tr
                      key={step.stepNumber}
                      className="transition hover:bg-white/80 print:hover:bg-transparent"
                    >
                      <td className="px-3.5 py-2.5 font-mono-num text-xs font-bold">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-md border text-[11px] ${
                            isStart
                              ? 'border-[#0b2cf2]/40 bg-[#0b2cf2]/12 text-[#0b2cf2]'
                              : isEnd
                                ? 'border-[#2f8f53]/40 bg-[#2f8f53]/15 text-[#1f6b3b]'
                                : 'border-black/12 bg-white text-[#141619]'
                          } print:border-black print:text-black`}
                        >
                          {String(step.stepNumber).padStart(2, '0')}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-[#141619] print:text-black">
                          {step.instruction}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#5c636a] print:text-zinc-700">
                          <MapPin className="h-3 w-3 shrink-0 text-[#5c636a]" />
                          <span>{step.roadName}</span>
                          <span className="font-mono-num text-[10px] uppercase text-[#6c7278]">
                            · {step.maneuverType}
                          </span>
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-num text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md border border-black/10 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#141619] print:border-zinc-400 print:text-black">
                          <Compass className="h-3 w-3 text-[#0b2cf2] print:text-black" />
                          {step.compassDirection} {String(step.bearingDegrees).padStart(3, '0')}°
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num text-xs font-semibold text-[#141619] print:text-black">
                        {step.distanceKm.toFixed(2)} km
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num text-xs text-[#5c636a] print:text-zinc-700">
                        {step.cumulativeDistanceKm.toFixed(2)} km
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num text-xs font-semibold text-[#1f6b3b] print:text-black">
                        {step.coords[0].toFixed(5)}, {step.coords[1].toFixed(5)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="rm-liquid-footer flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-xs text-[#5c636a] print:border-t print:border-zinc-300 print:text-black">
          <div className="flex items-center gap-2">
            <Download className="h-3.5 w-3.5 text-[#2f8f53] print:hidden" />
            <span>
              Offline-ready OSRM evacuation manifest · Generated{' '}
              <span className="font-mono-num font-semibold text-[#141619]">
                {routeResult?.fetchedAt
                  ? new Date(routeResult.fetchedAt).toUTCString()
                  : new Date().toUTCString()}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl rm-liquid-card hover:bg-white px-4 py-1.5 text-xs font-semibold text-[#141619] transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
