import { z } from 'zod';
import type { LatLngTuple } from './domain.ts';

export type OperationalMode =
  | 'REAL_CONNECTED'
  | 'DEGRADED_CONNECTIVITY'
  | 'DEMONSTRATION';

export type TelemetryFreshnessStatus =
  | 'LIVE'
  | 'DELAYED'
  | 'STALE'
  | 'OFFLINE'
  | 'SIMULATED';

export type FacilityType =
  | 'HOSPITAL'
  | 'CLINIC'
  | 'FIRE_STATION'
  | 'POLICE_STATION'
  | 'SHELTER'
  | 'WAREHOUSE'
  | 'DISASTER_OFFICE';

export type FacilityVerificationStatus =
  | 'VERIFIED_OFFICIAL'
  | 'PARTNER_VERIFIED'
  | 'COMMUNITY_REPORTED'
  | 'UNVERIFIED'
  | 'CLOSED'
  | 'UNKNOWN_STATUS';

export type FacilityOperationalStatus = 'OPEN' | 'LIMITED' | 'CLOSED' | 'UNKNOWN';

export interface OperationalRegion {
  id: string;
  name: string;
  displayName: string;
  country: string;
  state?: string;
  latitude: number;
  longitude: number;
  bbox?: [number, number, number, number]; // [south, north, west, east]
  timezone: string;
  zoom: number;
  isPreset?: boolean;
}

export const PRESET_REGIONS: OperationalRegion[] = [
  {
    id: 'REG-HYDERABAD',
    name: 'Hyderabad',
    displayName: 'Hyderabad, Telangana, India',
    country: 'India',
    state: 'Telangana, India',
    latitude: 17.385,
    longitude: 78.4867,
    timezone: 'Asia/Kolkata',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-TOKYO',
    name: 'Tokyo',
    displayName: 'Tokyo, Kanto, Japan',
    country: 'Japan',
    state: 'Kanto, Japan',
    latitude: 35.6762,
    longitude: 139.6503,
    timezone: 'Asia/Tokyo',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-SAN-FRANCISCO',
    name: 'San Francisco',
    displayName: 'San Francisco, California, USA',
    country: 'United States',
    state: 'California, USA',
    latitude: 37.7749,
    longitude: -122.4194,
    timezone: 'America/Los_Angeles',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-LONDON',
    name: 'London',
    displayName: 'London, England, United Kingdom',
    country: 'United Kingdom',
    state: 'England, UK',
    latitude: 51.5072,
    longitude: -0.1276,
    timezone: 'Europe/London',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-MANILA',
    name: 'Manila',
    displayName: 'Manila, Metro Manila, Philippines',
    country: 'Philippines',
    state: 'Metro Manila, PH',
    latitude: 14.5995,
    longitude: 120.9842,
    timezone: 'Asia/Manila',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-ISTANBUL',
    name: 'Istanbul',
    displayName: 'Istanbul, Marmara, Turkey',
    country: 'Turkey',
    state: 'Marmara, Turkey',
    latitude: 41.0082,
    longitude: 28.9784,
    timezone: 'Europe/Istanbul',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-NAIROBI',
    name: 'Nairobi',
    displayName: 'Nairobi, Kenya',
    country: 'Kenya',
    state: 'Nairobi, Kenya',
    latitude: -1.2921,
    longitude: 36.8219,
    timezone: 'Africa/Nairobi',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-SAO-PAULO',
    name: 'São Paulo',
    displayName: 'São Paulo, Brazil',
    country: 'Brazil',
    state: 'SP, Brazil',
    latitude: -23.5505,
    longitude: -46.6333,
    timezone: 'America/Sao_Paulo',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-SYDNEY',
    name: 'Sydney',
    displayName: 'Sydney, New South Wales, Australia',
    country: 'Australia',
    state: 'NSW, Australia',
    latitude: -33.8688,
    longitude: 151.2093,
    timezone: 'Australia/Sydney',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-VIJAYAWADA',
    name: 'Vijayawada',
    displayName: 'Vijayawada, Andhra Pradesh, India',
    country: 'India',
    state: 'Andhra Pradesh, India',
    latitude: 16.5062,
    longitude: 80.648,
    timezone: 'Asia/Kolkata',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-CHENNAI',
    name: 'Chennai',
    displayName: 'Chennai, Tamil Nadu, India',
    country: 'India',
    state: 'Tamil Nadu, India',
    latitude: 13.0827,
    longitude: 80.2707,
    timezone: 'Asia/Kolkata',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-MUMBAI',
    name: 'Mumbai',
    displayName: 'Mumbai, Maharashtra, India',
    country: 'India',
    state: 'Maharashtra, India',
    latitude: 19.076,
    longitude: 72.8777,
    timezone: 'Asia/Kolkata',
    zoom: 12,
    isPreset: true,
  },
  {
    id: 'REG-WAYANAD',
    name: 'Wayanad',
    displayName: 'Wayanad, Kerala, India',
    country: 'India',
    state: 'Kerala, India',
    latitude: 11.6854,
    longitude: 76.132,
    timezone: 'Asia/Kolkata',
    zoom: 12,
    isPreset: true,
  },
];

export interface HourlyForecastPoint {
  time: string;
  precipitationMm: number;
  precipitationProbabilityPct: number | null;
  windSpeedKmh: number;
}

export interface LiveWeatherReport {
  available: boolean;
  regionLabel: string;
  latitude: number;
  longitude: number;
  provider: 'OPEN_METEO' | 'MET_NORWAY' | 'UNAVAILABLE';
  imdAdapterStatus: 'NOT_CONFIGURED' | 'CONNECTED';
  observedAt: string;
  retrievedAt: string;
  freshness: 'FRESH' | 'STALE' | 'EXPIRED';
  temperatureC: number | null;
  precipitationMm: number | null;
  rainMm: number | null;
  windSpeedKmh: number | null;
  humidityPercent: number | null;
  weatherCode: number | null;
  condition: string;
  floodStormRiskScore: number | null; // 0..100 computed deterministically from live observations only
  floodStormRiskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'UNKNOWN';
  hourlyForecast: HourlyForecastPoint[];
  forecastNotice: string;
  sourceUrl?: string;
}

export interface DiscoveredFacility {
  id: string;
  osmId: string;
  regionId: string;
  name: string;
  facilityType: FacilityType;
  coords: LatLngTuple;
  address: string;
  source: 'OPENSTREETMAP_OVERPASS' | 'FIRESTORE_VERIFIED';
  verificationStatus: FacilityVerificationStatus;
  operationalStatus: FacilityOperationalStatus;
  observedAt: string;
  verifiedBy?: string;
  note?: string;
}

export interface LiveDisasterAlert {
  id: string;
  externalId: string;
  provider: 'GDACS' | 'NASA_EONET' | 'USGS' | 'CAP_XML';
  eventType: string;
  title: string;
  description: string;
  severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE' | 'MINOR';
  coords: LatLngTuple | null;
  distanceFromRegionKm: number | null;
  country: string;
  effectiveAt: string;
  expiresAt: string;
  isExpired: boolean;
  sourceUrl?: string;
  sourceType: 'OFFICIAL_SOURCE' | 'PARTNER_REPORTED' | 'SIMULATED';
  verificationStatus: 'VERIFIED' | 'CORROBORATED' | 'UNVERIFIED' | 'EXPIRED' | 'REJECTED';
}

export interface OsrmTurnStep {
  stepNumber: number;
  instruction: string;
  roadName: string;
  maneuverType: string;
  maneuverModifier?: string;
  distanceKm: number;
  cumulativeDistanceKm: number;
  durationMinutes: number;
  coords: LatLngTuple;
  bearingDegrees: number;
  compassDirection: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
}

export interface OsrmRouteResult {
  status: 'OSRM_LIVE' | 'GEOMETRIC_FALLBACK' | 'NO_SAFE_ROUTE';
  provider: 'OSRM_PUBLIC' | 'GEOMETRIC_FALLBACK';
  waypoints: LatLngTuple[];
  steps?: OsrmTurnStep[];
  distanceKm: number;
  etaMinutes: number;
  roadSummary: string;
  avoidedHazardsCount: number;
  detourApplied: boolean;
  fetchedAt: string;
  notice?: string;
}

export type DisasterCategory =
  | 'earthquake'
  | 'wildfire'
  | 'storm'
  | 'flood'
  | 'volcano'
  | 'tsunami'
  | 'drought'
  | 'other';

export type DisasterSeverity = 'low' | 'moderate' | 'high' | 'critical';

export type DisasterSourceName =
  | 'USGS'
  | 'NASA EONET'
  | 'GDACS'
  | 'WMO SWIC'
  | 'UN OCHA ReliefWeb';

export type DisasterGeoJsonGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] };

export interface GlobalDisasterProperties {
  id: string;
  title: string;
  country: string;
  category: DisasterCategory;
  severity: DisasterSeverity;
  timestamp: string;
  source: DisasterSourceName;
  url: string;
  description?: string;
  magnitudeOrLevel?: string;
  affectedRadiusKm?: number;
}

export interface GlobalDisasterFeature {
  type: 'Feature';
  id: string;
  geometry: DisasterGeoJsonGeometry;
  properties: GlobalDisasterProperties;
}

export interface GlobalDisasterFeatureCollection {
  type: 'FeatureCollection';
  features: GlobalDisasterFeature[];
  meta: {
    cached: boolean;
    ttlSeconds: number;
    generatedAt: string;
    expiresAt: string;
    totalFeatures: number;
    sources: {
      USGS: 'LIVE' | 'CACHED_FALLBACK' | 'UNAVAILABLE';
      'NASA EONET': 'LIVE' | 'CACHED_FALLBACK' | 'UNAVAILABLE';
      GDACS: 'LIVE' | 'CACHED_FALLBACK' | 'UNAVAILABLE';
      'WMO SWIC': 'LIVE' | 'CACHED_FALLBACK' | 'UNAVAILABLE';
      'UN OCHA ReliefWeb': 'LIVE' | 'CACHED_FALLBACK' | 'UNAVAILABLE';
    };
  };
}

export type GlobalShelterCategory =
  | 'social_facility_shelter'
  | 'disaster_help_point'
  | 'assembly_point'
  | 'refugee_site'
  | 'hospital'
  | 'community_centre';

export interface GlobalShelterProperties {
  id: string;
  osmId: string;
  name: string;
  category: GlobalShelterCategory;
  address: string;
  country?: string;
  source: 'OPENSTREETMAP_OVERPASS' | 'OPENSTREETMAP_NOMINATIM';
  capacityStatus: 'open' | 'unknown';
  timestamp: string;
  osmUrl: string;
}

export interface GlobalShelterFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  properties: GlobalShelterProperties;
}

export interface GlobalShelterFeatureCollection {
  type: 'FeatureCollection';
  features: GlobalShelterFeature[];
  meta: {
    cached: boolean;
    ttlSeconds: number;
    gridKey: string;
    provider: 'OPENSTREETMAP_OVERPASS' | 'OPENSTREETMAP_NOMINATIM' | 'UNAVAILABLE';
    fetchedAt: string;
    totalFeatures: number;
  };
}

export type CampCapacityStatus = 'open' | 'full' | 'urgent_needs';

export interface CampAvailableSupplies {
  water: boolean;
  food: boolean;
  medical: boolean;
  power: boolean;
}

export interface CrowdsourcedReliefCamp {
  id: string;
  name: string;
  country: string;
  region: string;
  coordinates: LatLngTuple; // [lat, lng]
  capacityStatus: CampCapacityStatus;
  supplies: CampAvailableSupplies;
  upvotes: number;
  verifiedByCommunity: boolean;
  reportedBy: string;
  contactOrNote?: string;
  timestamp: string;
}

export type IncidentTypeLive =
  | 'SOS'
  | 'ROAD_BLOCKED'
  | 'MEDICAL_EMERGENCY'
  | 'VEHICLE_BREAKDOWN'
  | 'WATER_RISING';

export type IncidentStatusLive =
  | 'OPEN'
  | 'ACKNOWLEDGED'
  | 'DISPATCHED'
  | 'RESOLVED'
  | 'CANCELLED';

export interface FieldIncidentRecord {
  id: string;
  regionId: string;
  organisationId: string;
  driverId: string;
  driverName?: string;
  vehicleId?: string;
  incidentType: IncidentTypeLive;
  status: IncidentStatusLive;
  severity: 'CRITICAL' | 'SEVERE' | 'HIGH' | 'MODERATE';
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  locationSource: 'DEVICE_GPS' | 'MANUAL_PIN' | 'REGION_CENTER_FALLBACK';
  note: string;
  verification: 'UNVERIFIED' | 'CORROBORATED' | 'VERIFIED' | 'REJECTED';
  source: 'FIELD_REPORTED' | 'OPERATOR_VERIFIED';
  idempotencyKey: string;
  acknowledgedBy?: string;
  observedAt: string;
  createdAt?: string;
  updatedAt?: string;
  isPending?: boolean;
  fromCache?: boolean;
}

export interface FirebaseUserProfile {
  uid: string;
  displayName: string;
  email?: string;
  role:
    | 'PLATFORM_ADMIN'
    | 'ORGANISATION_ADMIN'
    | 'EMERGENCY_COORDINATOR'
    | 'DISPATCHER'
    | 'FIELD_OFFICER'
    | 'DRIVER'
    | 'SUPPLIER'
    | 'VIEWER';
  organisationId: string;
  assignedVehicleId?: string;
  activeRegionId: string;
}

export interface FirebaseSyncStatus {
  mode: OperationalMode;
  authenticated: boolean;
  connected: boolean;
  fromCache: boolean;
  hasPendingWrites: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}

// Strict Zod Request Schemas for Live External API Proxies
export const RouteProxyRequestSchema = z.object({
  origin: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]),
  destination: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]),
  hazards: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        center: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]),
        radiusMeters: z.number().min(50).max(50000).optional(),
        polygon: z
          .array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]))
          .max(64)
          .optional(),
      }),
    )
    .max(25)
    .default([]),
});

export function slugifyRegionId(name: string, lat: number, lng: number): string {
  const clean = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const hash = `${Math.round(lat * 10)}_${Math.round(lng * 10)}`.replace(/-/g, 'M');
  return `REG-${clean || 'AREA'}-${hash}`;
}
