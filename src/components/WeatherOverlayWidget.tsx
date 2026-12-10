import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, CloudRain, Waves, Wind } from 'lucide-react';
import type { HazardZone, ThreatLevel, WeatherObservation } from '../types/domain.ts';
import type { LiveWeatherReport, OperationalMode } from '../types/live.ts';

interface WeatherOverlayWidgetProps {
  weather: (LiveWeatherReport & WeatherObservation) | WeatherObservation | undefined;
  hazards: HazardZone[];
  threatLevel: ThreatLevel;
  operationalMode?: OperationalMode;
  regionName?: string;
}

export const WeatherOverlayWidget: React.FC<WeatherOverlayWidgetProps> = React.memo(
  ({ weather, hazards, threatLevel, operationalMode = 'REAL_CONNECTED', regionName }) => {
    const [expanded, setExpanded] = useState(() =>
      typeof window !== 'undefined' ? window.innerWidth >= 640 : true,
    );

    const isDemo = operationalMode === 'DEMONSTRATION';

    const telemetry = useMemo(() => {
      const liveWx = weather as (LiveWeatherReport & WeatherObservation) | undefined;

      // REAL CONNECTED MODE: Never fabricate spikes or coerce missing values to zero
      if (!isDemo) {
        if (!liveWx?.available) {
          return {
            available: false,
            rainfallLabel: '—',
            windLabel: '—',
            tempLabel: '—',
            riskScore: null as number | null,
            riskLabel: 'UNAVAILABLE',
            riskColor: '#6c7278',
            isSpiking: false,
            condition: 'WEATHER DATA UNAVAILABLE',
            sourceTag: 'Weather Feed Offline',
            notice: 'Missing readings are never coerced to zero.',
          };
        }

        const score = liveWx.floodStormRiskScore ?? 0;
        const level = liveWx.floodStormRiskLevel ?? 'LOW';
        const riskColor =
          level === 'CRITICAL'
            ? '#e8554e'
            : level === 'HIGH'
              ? '#ea7a2e'
              : level === 'MODERATE'
                ? '#d49a16'
                : '#2f8f53';

        return {
          available: true,
          rainfallLabel:
            liveWx.precipitationMm !== null ? `${liveWx.precipitationMm.toFixed(1)}` : '—',
          windLabel: liveWx.windSpeedKmh !== null ? `${Math.round(liveWx.windSpeedKmh)}` : '—',
          tempLabel: liveWx.temperatureC !== null ? `${liveWx.temperatureC.toFixed(1)}°C` : '—',
          riskScore: score,
          riskLabel: level,
          riskColor,
          isSpiking: level === 'CRITICAL' || level === 'HIGH',
          condition: liveWx.condition,
          sourceTag: liveWx.provider === 'MET_NORWAY' ? 'MET Norway Live' : 'Open-Meteo Live',
          notice: liveWx.forecastNotice,
        };
      }

      // ISOLATED DEMONSTRATION MODE: Dynamic chaos exercise telemetry clearly labeled SIMULATED
      const activeHazards = hazards.filter((h) => h.active);
      const floodHazards = activeHazards.filter((h) => h.type === 'FLOOD');
      const bridgeHazards = activeHazards.filter((h) => h.type === 'BRIDGE_COLLAPSE');
      const outageHazards = activeHazards.filter((h) => h.type === 'OUTAGE');

      const baseRain = weather?.available ? (weather.precipitationMm ?? 0) : 2.4;
      const baseWind = weather?.available ? (weather.windSpeedKmh ?? 12) : 14;

      const rainSpike =
        floodHazards.length * 42.5 +
        bridgeHazards.length * 18.2 +
        outageHazards.length * 14.0 +
        (threatLevel === 'CRITICAL'
          ? 24.6
          : threatLevel === 'SEVERE'
            ? 14.8
            : threatLevel === 'ELEVATED'
              ? 6.4
              : 0);

      const windSpike =
        floodHazards.length * 28 +
        bridgeHazards.length * 16 +
        outageHazards.length * 22 +
        (threatLevel === 'CRITICAL'
          ? 16
          : threatLevel === 'SEVERE'
            ? 10
            : threatLevel === 'ELEVATED'
              ? 5
              : 0);

      const rainfallMmHr = Math.round((baseRain + rainSpike) * 10) / 10;
      const windKmh = Math.round(baseWind + windSpike);
      const rawRisk =
        12 +
        floodHazards.length * 46 +
        bridgeHazards.length * 22 +
        outageHazards.length * 16 +
        Math.min(20, Math.round(rainfallMmHr * 0.28)) +
        (threatLevel === 'CRITICAL' ? 18 : threatLevel === 'SEVERE' ? 10 : 0);

      const floodRiskIndex = Math.min(99, Math.max(8, rawRisk));
      const isSpiking =
        activeHazards.length > 0 || threatLevel === 'SEVERE' || threatLevel === 'CRITICAL';

      const riskLabel =
        floodRiskIndex >= 80
          ? 'CRITICAL'
          : floodRiskIndex >= 58
            ? 'SEVERE'
            : floodRiskIndex >= 35
              ? 'ELEVATED'
              : 'LOW';

      const riskColor =
        floodRiskIndex >= 80
          ? '#e8554e'
          : floodRiskIndex >= 58
            ? '#ea7a2e'
            : floodRiskIndex >= 35
              ? '#d49a16'
              : '#2f8f53';

      return {
        available: true,
        rainfallLabel: String(rainfallMmHr),
        windLabel: String(windKmh),
        tempLabel:
          weather?.available && weather.temperatureC !== null
            ? `${weather.temperatureC.toFixed(1)}°C`
            : 'Sim',
        riskScore: floodRiskIndex,
        riskLabel,
        riskColor,
        isSpiking,
        condition: isSpiking
          ? floodHazards.length > 0
            ? 'Simulated Cloudburst'
            : 'Simulated Squall'
          : weather?.available
            ? weather.condition
            : 'Simulated Corridor',
        sourceTag: 'SIMULATED',
        notice: 'Isolated demonstration mode — synthetic chaos values.',
      };
    }, [weather, hazards, threatLevel, isDemo]);

    return (
      <aside
        aria-label="Live Weather Telemetry Overlay"
        className="fixed left-3 sm:left-4 top-[148px] sm:top-[152px] lg:top-[110px] z-22 pointer-events-auto"
      >
        <div
          className={`rounded-[20px] rm-liquid-surface transition-all duration-300 ${
            expanded ? 'w-[224px] sm:w-[244px] p-3.5' : 'px-3 py-2'
          } ${telemetry.isSpiking ? 'ring-1 ring-[#e8554e]/45' : ''}`}
        >
          <button
            type="button"
            onClick={() => setExpanded((p) => !p)}
            aria-expanded={expanded}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: telemetry.riskColor }}
              />
              <span className="text-[11.5px] font-semibold text-[#141619] truncate">
                {expanded
                  ? `${regionName || 'Region'} Weather`
                  : telemetry.available
                    ? `${telemetry.tempLabel} · ${telemetry.rainfallLabel}mm`
                    : 'Weather Unavailable'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {isDemo && expanded && (
                <span className="text-[9px] font-mono-num font-bold uppercase text-amber-800">
                  SIM
                </span>
              )}
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#5c636a]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#5c636a]" />
              )}
            </div>
          </button>

          {expanded && (
            <div className="mt-2.5 space-y-2">
              <div className="text-[10px] font-mono-num text-[#5c636a] flex items-center justify-between gap-1">
                <span className="truncate">{telemetry.condition}</span>
                <span className="shrink-0">{telemetry.sourceTag}</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div className="p-2 rounded-[12px] rm-liquid-card">
                  <div className="flex items-center gap-1 text-[9.5px] text-[#5c636a]">
                    <CloudRain className="w-3 h-3 text-[#0b2cf2]" />
                    <span>Rainfall</span>
                  </div>
                  <div className="mt-0.5 text-[13.5px] font-mono-num font-bold text-[#141619]">
                    {telemetry.rainfallLabel}
                    <span className="text-[9.5px] font-normal text-[#5c636a] ml-0.5">mm/hr</span>
                  </div>
                </div>

                <div className="p-2 rounded-[12px] rm-liquid-card">
                  <div className="flex items-center gap-1 text-[9.5px] text-[#5c636a]">
                    <Wind className="w-3 h-3 text-[#141619]" />
                    <span>Wind</span>
                  </div>
                  <div className="mt-0.5 text-[13.5px] font-mono-num font-bold text-[#141619]">
                    {telemetry.windLabel}
                    <span className="text-[9.5px] font-normal text-[#5c636a] ml-0.5">km/h</span>
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-[12px] rm-liquid-card">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#4b5258]">
                    <Waves className="w-3 h-3" style={{ color: telemetry.riskColor }} />
                    Flood / Storm Risk
                  </span>
                  <span
                    className="font-mono-num font-bold"
                    style={{ color: telemetry.riskColor }}
                  >
                    {telemetry.riskScore !== null
                      ? `${telemetry.riskScore}/100 · ${telemetry.riskLabel}`
                      : 'UNKNOWN'}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${telemetry.riskScore ?? 0}%`,
                      backgroundColor: telemetry.riskColor,
                    }}
                  />
                </div>
              </div>

              <div className="text-[9.5px] text-[#5c636a] leading-tight">
                {telemetry.notice}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  },
);

WeatherOverlayWidget.displayName = 'WeatherOverlayWidget';
