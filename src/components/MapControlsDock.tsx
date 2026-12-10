import React, { useState } from 'react';
import { Compass, Crosshair, Layers, Loader2, LocateFixed, Minus, Plus, X } from 'lucide-react';
import { MAP_LAYER_DEFINITIONS } from '../services/interopExchange.ts';
import type { MapLayerId } from '../types/domain.ts';
import type { MapTileStyle } from './CommandMap.tsx';

interface MapControlsDockProps {
  activeRegionName?: string;
  is3D: boolean;
  tileStyle: MapTileStyle;
  showRoadGraph: boolean;
  enabledLayers: Set<MapLayerId>;
  gpsLocating?: boolean;
  gpsActive?: boolean;
  onLocateMe?: () => void;
  onToggle3D: () => void;
  onToggleTileStyle: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onToggleRoadGraph: () => void;
  onToggleLayer: (layerId: MapLayerId) => void;
}

export const MapControlsDock: React.FC<MapControlsDockProps> = React.memo(
  ({
    activeRegionName = 'Active Region',
    is3D,
    tileStyle,
    showRoadGraph,
    enabledLayers,
    gpsLocating = false,
    gpsActive = false,
    onLocateMe,
    onToggle3D,
    onToggleTileStyle,
    onZoomIn,
    onZoomOut,
    onRecenter,
    onToggleRoadGraph,
    onToggleLayer,
  }) => {
    const [layersOpen, setLayersOpen] = useState(false);

    const btnBase =
      'w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-semibold transition-all cursor-pointer';

    return (
      <>
        <div
          className="inline-flex flex-col md:flex-row items-center gap-1.5 px-1.5 py-2 md:px-2 md:py-1.5 rounded-full rm-glass-pill fixed right-2.5 top-[50%] -translate-y-1/2 md:right-auto md:top-auto md:translate-y-0 md:left-1/2 md:-translate-x-1/2 md:bottom-[calc(var(--dock-card-h)+12px)] z-24 pointer-events-auto"
          role="toolbar"
          aria-label="OpenStreetMap Controls"
        >
          <button
            type="button"
            data-guide-id="map-3d-toggle"
            onClick={onToggle3D}
            title="Toggle 3D Perspective Tilt"
            className={`${btnBase} ${
              is3D ? 'bg-[#141618] text-white shadow-md' : 'bg-white/22 text-white hover:bg-white/35'
            }`}
          >
            3D
          </button>

          <button
            type="button"
            onClick={onToggleTileStyle}
            title={
              tileStyle === 'OSM'
                ? 'Switch to Free OpenTopoMap Terrain'
                : 'Switch to Free OpenStreetMap Standard'
            }
            className={`${btnBase} ${
              tileStyle === 'TOPO'
                ? 'bg-[#141618] text-white shadow-md'
                : 'bg-white/22 text-white hover:bg-white/35'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom In"
            aria-label="Zoom In"
            className={`${btnBase} bg-white/22 text-white hover:bg-white/35`}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom Out"
            aria-label="Zoom Out"
            className={`${btnBase} bg-white/22 text-white hover:bg-white/35`}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          {onLocateMe && (
            <button
              type="button"
              data-guide-id="map-gps-locate"
              disabled={gpsLocating}
              onClick={onLocateMe}
              title="Pin My Live Device GPS Location"
              aria-label="Locate My Live GPS"
              className={`${btnBase} ${
                gpsActive
                  ? 'bg-[#0b2cf2] text-white shadow-md'
                  : 'bg-white/22 text-white hover:bg-white/35'
              } disabled:opacity-60`}
            >
              {gpsLocating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crosshair className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onRecenter}
            title={`Recenter on ${activeRegionName}`}
            aria-label={`Recenter on ${activeRegionName}`}
            className={`${btnBase} bg-white/22 text-white hover:bg-white/35`}
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-guide-id="map-layer-switcher"
            onClick={() => setLayersOpen((p) => !p)}
            title="Geospatial Layers & Provenance (10 Layers)"
            aria-label="Geospatial Layers"
            className={`${btnBase} ${
              layersOpen || showRoadGraph
                ? 'bg-[#141618] text-white shadow-md'
                : 'bg-white/22 text-white hover:bg-white/35'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Clean Liquid Frosted 10-Layer Geospatial Selector Popover */}
        {layersOpen && (
          <div className="fixed right-12 top-[50%] -translate-y-1/2 lg:right-auto lg:top-auto lg:translate-y-0 lg:left-1/2 lg:-translate-x-1/2 lg:bottom-[calc(var(--dock-card-h)+64px)] z-35 w-[min(88vw,328px)] rounded-[22px] rm-liquid-surface p-4 text-[#141619]">
            <div className="flex items-center justify-between pb-2.5 border-b border-black/8">
              <div className="min-w-0">
                <div className="text-[9.5px] font-mono-num uppercase text-[#0b2cf2] font-semibold tracking-wider">
                  OpenStreetMap Operational Layers
                </div>
                <div className="text-[13px] font-semibold truncate mt-0.5">
                  Source & Freshness Layers
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLayersOpen(false)}
                aria-label="Close layers selector"
                className="w-7 h-7 rounded-full bg-black/8 hover:bg-black/14 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5">
              {MAP_LAYER_DEFINITIONS.map((layer) => {
                const checked =
                  layer.id === 'ROAD_ACCESSIBILITY'
                    ? showRoadGraph
                    : enabledLayers.has(layer.id);
                return (
                  <label
                    key={layer.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-[12px] rm-liquid-card hover:bg-white/90 cursor-pointer text-[11px] transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        if (layer.id === 'ROAD_ACCESSIBILITY') {
                          onToggleRoadGraph();
                        } else {
                          onToggleLayer(layer.id);
                        }
                      }}
                      className="mt-0.5 accent-[#0b2cf2]"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#141619] leading-tight">
                        {layer.label}
                      </div>
                      <div className="text-[9.5px] font-mono-num text-[#6c7278] mt-0.5">
                        {layer.sourceType} · {layer.freshnessLabel}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </>
    );
  },
);

MapControlsDock.displayName = 'MapControlsDock';
