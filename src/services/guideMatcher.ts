import { GuideTarget, guideRegistry } from './guideRegistry';
import './guideRouteMap';

export interface GuideTargetMatch {
  target: GuideTarget;
  score: number;
  matchedBy: 'exact' | 'alias' | 'keyword' | 'synonym' | 'token' | 'fuzzy';
  isCurrentlyMounted: boolean;
}

export interface GuideMatchResult {
  query: string;
  normalizedQuery: string;
  status: 'MATCHED' | 'AMBIGUOUS' | 'NOT_FOUND';
  bestMatch?: GuideTargetMatch;
  candidates: GuideTargetMatch[];
  suggestions: GuideTarget[];
  explanation: string;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'in',
  'on',
  'at',
  'for',
  'of',
  'and',
  'or',
  'please',
  'can',
  'you',
  'me',
  'my',
  'how',
  'do',
  'i',
  'where',
  'is',
  'are',
  'take',
]);

/**
 * Domain synonym lookup table for 100% offline semantic normalization.
 */
const DOMAIN_SYNONYMS: Record<string, string[]> = {
  earthquake: ['disaster', 'usgs', 'seismic', 'tremor', 'hazards', 'alerts'],
  earthquakes: ['disaster', 'usgs', 'seismic', 'alerts'],
  flood: ['disaster', 'floods', 'inundation', 'water', 'blocked routes'],
  floods: ['disaster', 'flood', 'alerts', 'hazards'],
  cyclone: ['disaster', 'storm', 'hurricane', 'typhoon', 'gdacs', 'alerts'],
  wildfire: ['disaster', 'fire', 'nasa', 'smoke', 'alerts'],
  shelter: ['relief camps', 'camps', 'evacuation centers', 'safe camp'],
  shelters: ['relief camps', 'camps', 'evacuation centers', 'safe camp'],
  camp: ['relief camps', 'shelters', 'safe camp', 'pin camp'],
  camps: ['relief camps', 'shelters', 'safe camp'],
  supplies: ['inventory', 'warehouse', 'stock', 'medical kits', 'water', 'food packs'],
  supply: ['inventory', 'warehouse', 'stock', 'relief request'],
  stock: ['inventory', 'warehouse', 'supplies'],
  medicine: ['medical kits', 'inventory', 'supplies', 'warehouse'],
  medical: ['medical kits', 'inventory', 'supplies'],
  truck: ['fleet', 'vehicle', 'convoy', 'driver', 'track vehicle'],
  trucks: ['fleet', 'vehicle', 'convoy', 'track vehicle'],
  vehicle: ['fleet', 'trucks', 'track vehicle', 'driver'],
  vehicles: ['fleet', 'trucks', 'track vehicle'],
  car: ['fleet', 'vehicle', 'driver'],
  drone: ['fleet', 'frontier stack', 'ops hub'],
  route: ['routing', 'waypoints', 'evacuation route', 'osrm', 'blocked routes'],
  routes: ['routing', 'waypoints', 'evacuation route', 'blocked routes'],
  blocked: ['blocked routes', 'what if', 'waypoints', 'detour'],
  road: ['route', 'waypoints', 'blocked routes'],
  request: ['relief request', 'create request', 'order supplies', 'inventory'],
  order: ['orders', 'delivery history', 'relief request'],
  orders: ['orders', 'delivery history', 'shipments', 'verification'],
  history: ['delivery history', 'orders', 'shipments', 'audit log'],
  delivered: ['delivery', 'verification', 'pod', 'orders'],
  proof: ['pod', 'verification', 'qr handshake', 'orders'],
  vendor: ['supplier', 'suppliers', 'partner network'],
  vendors: ['supplier', 'suppliers', 'partner network'],
  report: ['analytics', 'reports', 'impact', 'evidence', 'ops hub'],
  reports: ['analytics', 'reports', 'impact', 'ops hub'],
  chart: ['analytics', 'impact', 'reports', 'ops hub'],
  role: ['settings', 'permissions', 'rbac'],
  permission: ['settings', 'permissions', 'rbac'],
};

/**
 * Direct canonical phrase-to-target-ID shortcuts for instant deterministic resolution.
 */
const CANONICAL_INTENT_ALIASES: Array<{ phrases: string[]; targetId: string }> = [
  {
    phrases: [
      'show disaster alerts',
      'disaster alerts',
      'live disasters',
      'global disaster tracker',
      'show earthquakes',
      'show floods',
    ],
    targetId: 'global-disaster-dock',
  },
  {
    phrases: [
      'open alerts drawer',
      'incident alerts',
      'show notifications',
      'manage incidents',
      'sos drawer',
    ],
    targetId: 'header-alerts-bell',
  },
  {
    phrases: [
      'find available supplies',
      'available supplies',
      'check warehouse inventory',
      'open inventory',
      'warehouse stock',
      'show supplies',
    ],
    targetId: 'nav-inventory',
  },
  {
    phrases: [
      'open relief camps',
      'show relief camps',
      'browse shelters',
      'relief camp list',
      'evacuation shelters',
    ],
    targetId: 'bottom-dock-camps',
  },
  {
    phrases: [
      'find nearest safe camp',
      'nearest shelter',
      'closest safe camp',
      'evacuate now',
    ],
    targetId: 'find-nearest-safe-camp',
  },
  {
    phrases: [
      'track a vehicle',
      'track vehicles',
      'fleet tracking',
      'show fleet units',
      'where are the trucks',
      'convoy tracker',
    ],
    targetId: 'bottom-dock-fleet-tab',
  },
  {
    phrases: [
      'show blocked routes',
      'evacuation waypoints',
      'export waypoints',
      'print driver route',
      'osrm waypoints',
      'route planning',
    ],
    targetId: 'evacuation-waypoints-button',
  },
  {
    phrases: [
      'create a relief request',
      'create relief request',
      'new relief request',
      'request emergency supplies',
      'manual relief order',
    ],
    targetId: 'inventory-order-form',
  },
  {
    phrases: [
      'open delivery history',
      'delivery history',
      'delivery verification',
      'view dispatched orders',
      'show orders',
    ],
    targetId: 'nav-orders',
  },
  {
    phrases: [
      'supplier management',
      'partner suppliers',
      'open supplier network',
      'cold chain suppliers',
    ],
    targetId: 'ops-hub-network-tab',
  },
  {
    phrases: [
      'dispatch coordination',
      '4-agent dispatch',
      'run swarm dispatch',
      'coordinate dispatch',
    ],
    targetId: 'header-quick-dispatch-button',
  },
  {
    phrases: [
      'analytics and reports',
      'open operations hub',
      'ops hub',
      '17-layer frontier',
    ],
    targetId: 'header-ops-hub-button',
  },
  {
    phrases: ['open settings', 'workspace settings', 'role permissions', 'rbac settings'],
    targetId: 'header-settings-button',
  },
];

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(input: string): string[] {
  const norm = normalizeText(input);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

/**
 * Computes classic Levenshtein edit distance between two strings (100% local).
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const cost = b.charAt(i - 1) === a.charAt(j - 1) ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[b.length][a.length];
}

/**
 * Character bigram Dice coefficient similarity in [0, 1].
 */
export function diceSimilarity(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, '');
  const s2 = b.replace(/\s+/g, '');
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams1 = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams1.set(bg, (bigrams1.get(bg) ?? 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams1.get(bg) ?? 0;
    if (count > 0) {
      bigrams1.set(bg, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (s1.length - 1 + (s2.length - 1));
}

function expandTokensWithSynonyms(tokens: string[]): {
  direct: string[];
  expanded: Set<string>;
} {
  const expanded = new Set<string>(tokens);
  for (const token of tokens) {
    const syns = DOMAIN_SYNONYMS[token];
    if (syns) {
      for (const syn of syns) {
        for (const subToken of tokenize(syn)) {
          expanded.add(subToken);
        }
      }
    }
  }
  return { direct: tokens, expanded };
}

/**
 * Matches a natural-language user query against the registered GuideTarget catalog
 * with zero network calls and zero external APIs.
 */
export function matchGuideQuery(
  rawQuery: string,
  currentRoute = '/',
  customTargets?: GuideTarget[]
): GuideMatchResult {
  const normalizedQuery = normalizeText(rawQuery);
  const targets =
    customTargets && customTargets.length > 0
      ? customTargets
      : guideRegistry.getAllKnownTargets();
  const mountedIds = new Set(
    guideRegistry.getActiveTargets(currentRoute).map((active) => active.id)
  );
  const suggestions = guideRegistry.getContextualSuggestions(currentRoute, 6);

  if (!normalizedQuery) {
    return {
      query: rawQuery,
      normalizedQuery,
      status: 'NOT_FOUND',
      candidates: [],
      suggestions,
      explanation: 'Type a command or select a quick action below to guide you.',
    };
  }

  // 1. Check canonical predefined intent aliases first
  for (const entry of CANONICAL_INTENT_ALIASES) {
    for (const phrase of entry.phrases) {
      const normPhrase = normalizeText(phrase);
      if (normalizedQuery === normPhrase) {
        const target = targets.find((t) => t.id === entry.targetId);
        if (target) {
          const match: GuideTargetMatch = {
            target,
            score: 100,
            matchedBy: 'alias',
            isCurrentlyMounted: mountedIds.has(target.id),
          };
          return {
            query: rawQuery,
            normalizedQuery,
            status: 'MATCHED',
            bestMatch: match,
            candidates: [match],
            suggestions,
            explanation: target.description,
          };
        }
      }
    }
  }

  const queryTokens = tokenize(normalizedQuery);
  const { direct, expanded } = expandTokensWithSynonyms(queryTokens);

  const scored: GuideTargetMatch[] = [];

  for (const target of targets) {
    const normTitle = normalizeText(target.title);
    const normArea = normalizeText(target.area);
    const normId = normalizeText(target.id);
    const normAliases = target.aliases.map(normalizeText);
    const normKeywords = target.keywords.map(normalizeText);
    const isMounted = mountedIds.has(target.id);
    const routeBonus =
      isMounted || target.route === currentRoute || target.route === '*' ? 3 : 0;

    let score = 0;
    let matchedBy: GuideTargetMatch['matchedBy'] = 'fuzzy';

    // Exact match on ID, title, or area
    if (
      normalizedQuery === normTitle ||
      normalizedQuery === normId ||
      normalizedQuery === normArea
    ) {
      score = 100 + routeBonus;
      matchedBy = 'exact';
    }
    // Exact match on target alias
    else if (normAliases.includes(normalizedQuery)) {
      score = 98 + routeBonus;
      matchedBy = 'alias';
    }
    // Exact match on a target keyword
    else if (normKeywords.includes(normalizedQuery)) {
      score = 94 + routeBonus;
      matchedBy = 'keyword';
    } else {
      // Substring / phrase containment
      if (normTitle.includes(normalizedQuery) || normalizedQuery.includes(normTitle)) {
        score = Math.max(score, 84);
        matchedBy = 'exact';
      }
      for (const alias of normAliases) {
        if (alias.includes(normalizedQuery) || normalizedQuery.includes(alias)) {
          score = Math.max(score, 86);
          matchedBy = 'alias';
        }
      }
      for (const kw of normKeywords) {
        if (kw.length >= 3 && (kw.includes(normalizedQuery) || normalizedQuery.includes(kw))) {
          score = Math.max(score, 80);
          if (matchedBy === 'fuzzy') matchedBy = 'keyword';
        }
      }

      // Token-level scoring against title, area, keywords, aliases, and description
      const corpusTokens = new Set<string>([
        ...tokenize(target.title),
        ...tokenize(target.area),
        ...target.keywords.flatMap(tokenize),
        ...target.aliases.flatMap(tokenize),
      ]);
      const descTokens = new Set<string>(tokenize(target.description));

      if (direct.length > 0) {
        let directHits = 0;
        let synonymHits = 0;
        let fuzzyTokenHits = 0;

        for (const qToken of direct) {
          if (corpusTokens.has(qToken)) {
            directHits += 1;
          } else if (descTokens.has(qToken)) {
            directHits += 0.55;
          } else {
            // Check prefix or Levenshtein <= 2 on individual tokens
            let bestTokenSim = 0;
            for (const cToken of corpusTokens) {
              if (cToken.startsWith(qToken) || qToken.startsWith(cToken)) {
                bestTokenSim = Math.max(bestTokenSim, 0.85);
              } else if (qToken.length >= 4 && cToken.length >= 4) {
                const dist = levenshteinDistance(qToken, cToken);
                if (dist === 1) bestTokenSim = Math.max(bestTokenSim, 0.82);
                else if (dist === 2 && qToken.length >= 6) {
                  bestTokenSim = Math.max(bestTokenSim, 0.68);
                }
              }
            }
            if (bestTokenSim > 0) {
              fuzzyTokenHits += bestTokenSim;
            }
          }
        }

        // Check expanded synonym hits
        for (const synToken of expanded) {
          if (!direct.includes(synToken) && corpusTokens.has(synToken)) {
            synonymHits += 1;
          }
        }

        const directRatio = directHits / direct.length;
        const fuzzyRatio = fuzzyTokenHits / direct.length;
        const tokenScore =
          directRatio * 74 +
          Math.min(18, synonymHits * 7) +
          fuzzyRatio * 58;

        if (tokenScore > score) {
          score = tokenScore;
          if (directHits > 0) matchedBy = 'token';
          else if (synonymHits > 0) matchedBy = 'synonym';
          else matchedBy = 'fuzzy';
        }
      }

      // Whole-phrase Dice bigram similarity against title & aliases for typos
      const titleDice = diceSimilarity(normalizedQuery, normTitle);
      const bestAliasDice = normAliases.reduce(
        (max, al) => Math.max(max, diceSimilarity(normalizedQuery, al)),
        0
      );
      const bestKwDice = normKeywords.reduce(
        (max, kw) => Math.max(max, diceSimilarity(normalizedQuery, kw)),
        0
      );
      const maxDice = Math.max(titleDice, bestAliasDice, bestKwDice);
      if (maxDice >= 0.58) {
        const diceScore = Math.round(maxDice * 82);
        if (diceScore > score) {
          score = diceScore;
          matchedBy = 'fuzzy';
        }
      }

      if (score > 0) {
        score += routeBonus;
      }
    }

    if (score >= 32) {
      scored.push({
        target,
        score: Math.min(100, Math.round(score)),
        matchedBy,
        isCurrentlyMounted: isMounted,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      query: rawQuery,
      normalizedQuery,
      status: 'NOT_FOUND',
      candidates: [],
      suggestions,
      explanation: `No control matched "${rawQuery}". Try one of the verified ReliefMesh commands below.`,
    };
  }

  const top = scored[0];
  const second = scored[1];
  const isClearMargin = !second || top.score - second.score >= 8;
  const isUniqueExactOrAlias =
    (top.matchedBy === 'exact' || top.matchedBy === 'alias') &&
    (!second || second.score < top.score);

  // Resolve immediately only if there is a unique exact/alias winner or clear scoring margin
  if (isUniqueExactOrAlias || isClearMargin || (top.score >= 88 && (!second || top.score - second.score >= 5))) {
    return {
      query: rawQuery,
      normalizedQuery,
      status: 'MATCHED',
      bestMatch: top,
      candidates: scored.slice(0, 4),
      suggestions,
      explanation: top.target.description,
    };
  }

  // Otherwise surface a concise disambiguation list of the closest targets
  const closeCandidates = scored
    .filter((c) => top.score - c.score <= 12)
    .slice(0, 4);

  return {
    query: rawQuery,
    normalizedQuery,
    status: 'AMBIGUOUS',
    bestMatch: top,
    candidates: closeCandidates,
    suggestions,
    explanation: `Found ${closeCandidates.length} related controls for "${rawQuery}". Choose the exact feature you want to inspect:`,
  };
}
