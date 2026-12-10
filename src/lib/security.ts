/**
 * Shared security & bounded-caching primitives used across client and server.
 */

const SAFE_OSM_ID_PATTERN = /^(node|way|relation)\/\d{1,15}$/;

/**
 * Validates and normalizes an external URL, permitting only http: and https: protocols.
 * Blocks javascript:, data:, vbscript:, file:, and malformed links.
 */
export function sanitizeExternalUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Builds a strictly validated OpenStreetMap element link from an OSM identifier (e.g. "node/12345").
 */
export function buildSafeOsmUrl(osmId?: string | null): string | null {
  if (!osmId || typeof osmId !== 'string') return null;
  const trimmed = osmId.trim();
  if (!SAFE_OSM_ID_PATTERN.test(trimmed)) return null;
  return `https://www.openstreetmap.org/${trimmed}`;
}

/**
 * Memory-bounded TTL cache to prevent unbounded map growth on long-running servers.
 */
export class BoundedTtlCache<K, V> {
  private readonly store = new Map<K, { value: V; expiresAt: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number,
  ) {}

  get(key: K, now = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: K, value: V, ttlMs = this.defaultTtlMs, now = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  get size(): number {
    return this.store.size;
  }
}
