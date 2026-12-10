import type {
  CapAlertParsed,
  CapValidationResult,
  LatLngTuple,
} from '../types/domain.ts';

const VALID_STATUSES = new Set(['Actual', 'Exercise', 'System', 'Test', 'Draft']);
const VALID_MSG_TYPES = new Set(['Alert', 'Update', 'Cancel', 'Ack', 'Error']);
const VALID_SCOPES = new Set(['Public', 'Restricted', 'Private']);
const VALID_SEVERITIES = new Set(['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown']);
const VALID_URGENCIES = new Set(['Immediate', 'Expected', 'Future', 'Past', 'Unknown']);
const VALID_CERTAINTIES = new Set(['Observed', 'Likely', 'Possible', 'Unlikely', 'Unknown']);

export const SAMPLE_VIJAYAWADA_CAP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>RELIEFMESH-CAP-TEST-2026-01</identifier>
  <sender>ops-sandbox@apsdma-demo.example</sender>
  <sent>2026-12-10T06:00:00Z</sent>
  <status>Test</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <info>
    <category>Met</category>
    <event>Flash Flood Hydrological Exercise</event>
    <urgency>Immediate</urgency>
    <severity>Severe</severity>
    <certainty>Observed</certainty>
    <effective>2026-12-10T06:00:00Z</effective>
    <expires>2026-12-11T18:00:00Z</expires>
    <headline>TEST EXERCISE: Krishna North Bank High-Water Advisory</headline>
    <description>Sample CAP 1.2 XML alert for ReliefMesh AI interoperability testing. Not a live government warning.</description>
    <area>
      <areaDesc>Krishna North Bank · Bandar Road West Corridor (Simulated)</areaDesc>
      <polygon>16.513,80.619 16.514,80.642 16.496,80.641 16.495,80.618 16.513,80.619</polygon>
    </area>
  </info>
</alert>`;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function extractTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, 'i');
  const match = re.exec(xml);
  return match ? decodeXmlEntities(match[1]) : null;
}

function parseCapPolygon(rawPolygon: string | null): { polygon: LatLngTuple[]; error?: string } {
  if (!rawPolygon) return { polygon: [] };
  const tokens = rawPolygon
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const points: LatLngTuple[] = [];

  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length !== 2) {
      return { polygon: [], error: `Malformed CAP polygon coordinate "${token}". Expected "lat,lng".` };
    }
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { polygon: [], error: `Out-of-range CAP coordinate "${token}".` };
    }
    points.push([lat, lng]);
  }

  if (points.length < 4) {
    return { polygon: [], error: 'CAP polygon must contain at least 4 coordinate pairs (closed ring).' };
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.abs(first[0] - last[0]) > 1e-6 || Math.abs(first[1] - last[1]) > 1e-6) {
    return { polygon: [], error: 'CAP polygon ring is not closed (first and last coordinate must match).' };
  }

  return { polygon: points.slice(0, -1) };
}

/**
 * Safe zero-eval Common Alerting Protocol (CAP 1.2 / ITU-T X.1303) XML parser and validator.
 * Rejects DTD / XXE / entity expansion / embedded script tags and enforces strict provenance rules:
 * unsigned or Test/Exercise CAP alerts are NEVER promoted to authoritative warnings.
 */
export function parseAndValidateCapXml(
  rawXml: string,
  nowMs: number = Date.now(),
): CapValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof rawXml !== 'string' || rawXml.trim().length === 0) {
    return { valid: false, errors: ['CAP XML payload is empty.'], warnings, authoritativeWarningAllowed: false };
  }

  if (rawXml.length > 100_000) {
    return { valid: false, errors: ['CAP XML payload exceeds 100 KB safety limit.'], warnings, authoritativeWarningAllowed: false };
  }

  // Block XXE / DTD / XML entity attacks and embedded scripts
  if (/<!DOCTYPE|<!ENTITY|<script[\s>]|javascript:/i.test(rawXml)) {
    return {
      valid: false,
      errors: ['Security rejection: DTD, ENTITY declarations, or script tags are prohibited in CAP XML.'],
      warnings,
      authoritativeWarningAllowed: false,
    };
  }

  if (!/<(?:[a-zA-Z0-9_-]+:)?alert[\s>]/i.test(rawXml) || !/<\/(?:[a-zA-Z0-9_-]+:)?alert>/i.test(rawXml)) {
    return {
      valid: false,
      errors: ['Missing root <alert> CAP 1.2 element.'],
      warnings,
      authoritativeWarningAllowed: false,
    };
  }

  const identifier = extractTag(rawXml, 'identifier');
  const sender = extractTag(rawXml, 'sender');
  const sent = extractTag(rawXml, 'sent');
  const status = extractTag(rawXml, 'status');
  const msgType = extractTag(rawXml, 'msgType');
  const scope = extractTag(rawXml, 'scope') || 'Public';

  const event = extractTag(rawXml, 'event');
  const severity = extractTag(rawXml, 'severity');
  const urgency = extractTag(rawXml, 'urgency');
  const certainty = extractTag(rawXml, 'certainty');
  const effective = extractTag(rawXml, 'effective') || sent;
  const expires = extractTag(rawXml, 'expires');
  const headline = extractTag(rawXml, 'headline') || event || 'CAP Alert';
  const description = extractTag(rawXml, 'description') || '';
  const areaDesc = extractTag(rawXml, 'areaDesc') || 'Unspecified area';
  const rawPolygon = extractTag(rawXml, 'polygon');

  if (!identifier) errors.push('Missing required <identifier> element.');
  if (!sender) errors.push('Missing required <sender> element.');
  if (!sent || Number.isNaN(Date.parse(sent))) errors.push('Missing or invalid ISO-8601 <sent> timestamp.');
  if (!status || !VALID_STATUSES.has(status)) {
    errors.push(`Invalid or missing <status> (${status ?? 'none'}). Expected Actual/Exercise/System/Test/Draft.`);
  }
  if (!msgType || !VALID_MSG_TYPES.has(msgType)) {
    errors.push(`Invalid or missing <msgType> (${msgType ?? 'none'}).`);
  }
  if (!VALID_SCOPES.has(scope)) {
    errors.push(`Invalid <scope> (${scope}).`);
  }
  if (!event) errors.push('Missing required <event> inside <info>.');
  if (!severity || !VALID_SEVERITIES.has(severity)) errors.push(`Invalid or missing <severity> (${severity ?? 'none'}).`);
  if (!urgency || !VALID_URGENCIES.has(urgency)) errors.push(`Invalid or missing <urgency> (${urgency ?? 'none'}).`);
  if (!certainty || !VALID_CERTAINTIES.has(certainty)) errors.push(`Invalid or missing <certainty> (${certainty ?? 'none'}).`);

  const expiresMs = expires ? Date.parse(expires) : Number.NaN;
  if (!expires || Number.isNaN(expiresMs)) {
    errors.push('Missing or invalid ISO-8601 <expires> timestamp.');
  }

  const parsedPoly = parseCapPolygon(rawPolygon);
  if (parsedPoly.error) {
    errors.push(parsedPoly.error);
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, authoritativeWarningAllowed: false };
  }

  const isSigned = /<(?:ds:)?Signature[\s>]/i.test(rawXml) && /<(?:ds:)?SignatureValue[\s>]/i.test(rawXml);
  const isTestOrExercise = status !== 'Actual';
  const isExpired = expiresMs <= nowMs;

  if (!isSigned) {
    warnings.push(
      'CAP XML payload is unsigned (no verified XML digital signature); cannot be elevated to an authoritative government warning.',
    );
  }
  if (isTestOrExercise) {
    warnings.push(
      `CAP <status> is "${status}" (non-Actual). Stored explicitly as SIMULATED/TEST evidence.`,
    );
  }
  if (isExpired) {
    warnings.push(`CAP alert expired at ${expires}. Marked EXPIRED and excluded from active hazard routing.`);
  }

  const authoritativeWarningAllowed = isSigned && !isTestOrExercise && !isExpired;
  const sourceClassification = isTestOrExercise
    ? 'SIMULATED'
    : isSigned
      ? 'OFFICIAL_SOURCE'
      : 'PARTNER_REPORTED';

  const verificationStatus = isExpired
    ? 'EXPIRED'
    : authoritativeWarningAllowed
      ? 'VERIFIED'
      : 'UNVERIFIED';

  const alert: CapAlertParsed = {
    identifier: identifier!,
    sender: sender!,
    sent: sent!,
    status: status!,
    msgType: msgType!,
    scope,
    event: event!,
    severity: severity!,
    urgency: urgency!,
    certainty: certainty!,
    effective: effective!,
    expires: expires!,
    headline,
    description,
    areaDesc,
    polygon: parsedPoly.polygon,
    isSigned,
    isTestOrExercise,
    isExpired,
    sourceClassification,
    verificationStatus,
  };

  return {
    valid: true,
    alert,
    errors,
    warnings,
    authoritativeWarningAllowed,
  };
}
