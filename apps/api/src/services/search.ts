/** Lightweight typo-tolerant & synonym-aware search scoring (no external index required). */
const SYNONYM_GROUPS: string[][] = [
  ['ecommerce', 'e-commerce', 'store', 'shop', 'storefront', 'retail', 'commerce', 'cart', 'checkout'],
  ['booking', 'schedule', 'scheduling', 'appointment', 'appointments', 'calendar', 'reservation', 'salon', 'clinic'],
  ['dashboard', 'analytics', 'metrics', 'reporting', 'bi', 'charts', 'admin', 'insights'],
  ['website', 'site', 'landing', 'corporate', 'brochure', 'marketing', 'company'],
  ['saas', 'subscription', 'multi-tenant', 'b2b', 'platform', 'starter'],
  ['mobile', 'app', 'ios', 'android', 'expo', 'react-native', 'push', 'swift'],
  ['api', 'backend', 'gateway', 'rest', 'service', 'server', 'microservice'],
  ['education', 'school', 'lms', 'learning', 'student', 'course', 'academy'],
  ['security', 'audit', 'pentest', 'reverse', 'binary', 'decompiler', 'ghidra', 'compliance'],
  ['geospatial', 'map', 'maps', 'globe', 'spatial', 'gis', '3d'],
  ['distributed', 'erlang', 'otp', 'concurrency', 'runtime', 'fault-tolerant'],
  ['payment', 'payments', 'billing', 'invoice', 'paystack', 'payfast', 'ozow', 'yoco'],
];

const SYNONYM_MAP = new Map<string, Set<string>>();
for (const group of SYNONYM_GROUPS) {
  const set = new Set(group);
  for (const w of group) SYNONYM_MAP.set(w, set);
}

/** Bounded Damerau-Levenshtein distance for typo matching. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) val = Math.min(val, dp[i - 2]![j - 2]! + cost);
      dp[i]![j] = val;
    }
  }
  return dp[m]![n]!;
}

export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9-]+/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
}

export function expandQueryTerms(query: string): Array<{ term: string; synonyms: Set<string> }> {
  return tokenize(query).map((term) => ({ term, synonyms: SYNONYM_MAP.get(term) ?? new Set([term]) }));
}

export interface SearchableTemplate {
  name: string; summary: string; description?: string; category: string; industry?: string;
  tags: string[]; technologies: string[]; platforms: string[];
}

/** Returns 0 if no match, otherwise a positive relevance score. */
export function scoreTemplateMatch(t: SearchableTemplate, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 1;
  const hay = [t.name, t.summary, t.description ?? '', t.category, t.industry ?? '', ...t.tags, ...t.technologies, ...t.platforms].join(' ').toLowerCase();
  if (hay.includes(q)) return t.name.toLowerCase().includes(q) ? 100 : 60;
  const hayTokens = new Set(tokenize(hay));
  const hayArr = [...hayTokens];
  const terms = expandQueryTerms(q);
  if (!terms.length) return 1;

  let score = 0;
  for (const { term, synonyms } of terms) {
    let best = 0;
    if (hay.includes(term)) best = t.name.toLowerCase().includes(term) ? 40 : 25;
    if (!best) {
      for (const syn of synonyms) {
        if (hayTokens.has(syn) || hay.includes(syn)) { best = Math.max(best, 18); break; }
      }
    }
    if (!best && term.length >= 4) {
      const maxDist = term.length >= 7 ? 2 : 1;
      for (const w of hayArr) {
        if (w.length >= 3 && editDistance(term, w) <= maxDist) { best = 12; break; }
      }
    }
    if (!best) return 0; // require every query term to match directly, via synonym, or within typo tolerance
    score += best;
  }
  return score;
}
