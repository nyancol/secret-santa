import type { FastifyInstance } from "fastify";
import { rateLimitPresets } from "../security.js";
import { normalizeCountry } from "./validation.js";

export interface AddressSuggestion {
  label: string;
  street: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  source: "ban" | "photon";
}

interface CacheEntry {
  expires: number;
  data: AddressSuggestion[];
}

const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;

function cacheGet(key: string): AddressSuggestion[] | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}

function cacheSet(key: string, data: AddressSuggestion[]): void {
  if (cache.size > 200) cache.clear();
  cache.set(key, { expires: Date.now() + CACHE_TTL_MS, data });
}

export function clearAddressCache(): void {
  cache.clear();
}

async function fetchJson(url: string, timeoutMs = 4000): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function mapBan(doc: any, limit: number): AddressSuggestion[] {
  const feats = Array.isArray(doc?.features) ? doc.features.slice(0, limit) : [];
  return feats
    .map((f: any) => {
      const p = f?.properties ?? {};
      // BAN `type` is housenumber/street/locality/municipality. Only address
      // types carry a street; a municipality match (e.g. picking "Lyon" in the
      // city box) must not masquerade as a street.
      const kind = typeof p.type === "string" ? p.type : null;
      const name = typeof p.name === "string" ? p.name : null;
      const street = kind === null || kind === "housenumber" || kind === "street" ? name : null;
      const city = typeof p.city === "string" ? p.city : null;
      const postalCode = typeof p.postcode === "string" ? p.postcode : null;
      const label =
        typeof p.label === "string"
          ? p.label
          : [street, postalCode, city].filter(Boolean).join(", ");
      if (!label) return null;
      return {
        label,
        street,
        city,
        postalCode,
        country: "France",
        source: "ban" as const,
      };
    })
    .filter(Boolean) as AddressSuggestion[];
}

function photonStreet(p: any): string | null {
  // Only a real street address counts as a street: a city/place match (e.g.
  // picking "Dublin" in the city box) must not fill the street with the name.
  const num = typeof p.housenumber === "string" ? p.housenumber : "";
  const street = typeof p.street === "string" ? p.street : "";
  return `${num} ${street}`.trim() || null;
}

function photonCity(p: any): string | null {
  for (const k of ["city", "town", "village", "municipality", "county"]) {
    if (typeof p[k] === "string" && p[k].trim()) return p[k];
  }
  return null;
}

function mapPhoton(
  doc: any,
  limit: number,
  onlyIe: boolean,
  cityFilter: string,
): AddressSuggestion[] {
  const feats = Array.isArray(doc?.features) ? doc.features : [];
  const filtered =
    onlyIe && feats.some((f: any) => f?.properties?.countrycode === "IE")
      ? feats.filter((f: any) => f?.properties?.countrycode === "IE")
      : feats;
  const mapped = filtered
    .map((f: any) => {
      const p = f?.properties ?? {};
      const street = photonStreet(p);
      const city = photonCity(p);
      const postalCode = typeof p.postcode === "string" ? p.postcode : null;
      const country = typeof p.country === "string" ? p.country : null;
      const label =
        [street, postalCode, city, !city ? country : null].filter(Boolean).join(", ") ||
        (typeof p.name === "string" ? p.name : null);
      if (!label) return null;
      return { label, street, city, postalCode, country, source: "photon" as const };
    })
    .filter(Boolean) as AddressSuggestion[];
  // When the street field is scoped to a city, keep only suggestions from
  // that city; fall back to the ranked list when nothing matches (e.g. the
  // provider names a suburb instead of the city).
  const want = cityFilter.trim().toLowerCase();
  if (!want) return mapped.slice(0, limit);
  const matching = mapped.filter(
    (s) => (s.city ?? "").toLowerCase() === want || s.label.toLowerCase().includes(want),
  );
  return (matching.length > 0 ? matching : mapped).slice(0, limit);
}

export function registerAddressRoutes(app: FastifyInstance): void {
  // Same-origin proxy to BAN (FR) + Photon (IE/other): no API key, keeps the
  // UI on `connect-src 'self'` semantics and lets us rate-limit + cache.
  app.get("/api/v1/addresses/suggest", { config: rateLimitPresets.google }, async (req, reply) => {
    const q = req.query as any;
    const query = typeof q?.q === "string" ? q.q.trim() : "";
    const countryRaw = typeof q?.country === "string" ? q.country : "";
    const cityRaw = typeof q?.city === "string" ? q.city.trim() : "";
    const limitRaw = Number(q?.limit ?? 5);
    const limit = Number.isFinite(limitRaw) ? Math.min(8, Math.max(1, Math.floor(limitRaw))) : 5;
    if (query.length < 3) return { suggestions: [] };

    const code = normalizeCountry(countryRaw);
    const key = `${code}|${cityRaw.toLowerCase()}|${query.toLowerCase()}|${limit}`;
    const hit = cacheGet(key);
    if (hit) return { suggestions: hit };

    // A filled city scopes street suggestions to that city; an empty city
    // searches the whole country.
    const scopedQuery = cityRaw ? `${query} ${cityRaw}` : query;
    let suggestions: AddressSuggestion[] = [];
    if (code === "FR") {
      const url =
        `https://api-adresse.data.gouv.fr/search/?` +
        `q=${encodeURIComponent(scopedQuery)}&limit=${limit}&autocomplete=1`;
      const doc = await fetchJson(url);
      if (doc) suggestions = mapBan(doc, limit);
    } else {
      const url =
        `https://photon.komoot.io/api/?q=${encodeURIComponent(scopedQuery)}` +
        `&limit=${limit}&lang=en`;
      const doc = await fetchJson(url);
      if (doc) suggestions = mapPhoton(doc, limit, code === "IE", cityRaw);
    }
    cacheSet(key, suggestions);
    return { suggestions };
  });
}
