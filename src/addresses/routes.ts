import type { FastifyInstance } from "fastify";
import { rateLimitPresets } from "../security.js";
import { normalizeCountry } from "./validation.js";
import { addressCache } from "./cache.js";

export interface AddressSuggestion {
  label: string;
  street: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  source: "ban" | "photon";
}

export { clearAddressCache } from "./cache.js";

async function fetchJson(url: string, timeoutMs = 4000): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
  } catch (err) {
    throw new Error(`upstream fetch failed for ${new URL(url).host}`, { cause: err });
  }
  if (!res.ok) throw new Error(`upstream ${new URL(url).host} responded ${res.status}`);
  try {
    return (await res.json()) as unknown;
  } catch (err) {
    throw new Error(`upstream ${new URL(url).host} returned invalid JSON`, { cause: err });
  }
}

function mapBan(doc: unknown, limit: number): AddressSuggestion[] {
  const features = (doc as { features?: unknown } | null | undefined)?.features;
  const feats = Array.isArray(features) ? features.slice(0, limit) : [];
  return feats
    .map((f: unknown) => {
      const p =
        (f as { properties?: Record<string, unknown> } | null | undefined)?.properties ?? {};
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

function photonStreet(p: Record<string, unknown>): string | null {
  // Only a real street address counts as a street: a city/place match (e.g.
  // picking "Dublin" in the city box) must not fill the street with the name.
  const num = typeof p.housenumber === "string" ? p.housenumber : "";
  const street = typeof p.street === "string" ? p.street : "";
  return `${num} ${street}`.trim() || null;
}

function photonCity(p: Record<string, unknown>): string | null {
  for (const k of ["city", "town", "village", "municipality", "county"]) {
    if (typeof p[k] === "string" && (p[k] as string).trim()) return p[k] as string;
  }
  return null;
}

function mapPhoton(
  doc: unknown,
  limit: number,
  onlyIe: boolean,
  cityFilter: string,
): AddressSuggestion[] {
  const features = (doc as { features?: unknown } | null | undefined)?.features;
  const feats: unknown[] = Array.isArray(features) ? features : [];
  const isIe = (f: unknown): boolean =>
    (f as { properties?: Record<string, unknown> } | null | undefined)?.properties?.countrycode ===
    "IE";
  const filtered = onlyIe && feats.some(isIe) ? feats.filter(isIe) : feats;
  const mapped = filtered
    .map((f: unknown) => {
      const p =
        (f as { properties?: Record<string, unknown> } | null | undefined)?.properties ?? {};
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
  app.get("/api/v1/addresses/suggest", { config: rateLimitPresets.google }, async (req, _reply) => {
    const q = req.query as
      { q?: string; country?: string; city?: string; limit?: unknown } | undefined;
    const query = typeof q?.q === "string" ? q.q.trim() : "";
    const countryRaw = typeof q?.country === "string" ? q.country : "";
    const cityRaw = typeof q?.city === "string" ? q.city.trim() : "";
    const limitRaw = Number(q?.limit ?? 5);
    const limit = Number.isFinite(limitRaw) ? Math.min(8, Math.max(1, Math.floor(limitRaw))) : 5;
    if (query.length < 3) return { suggestions: [] };

    const code = normalizeCountry(countryRaw);
    const key = `${code}|${cityRaw.toLowerCase()}|${query.toLowerCase()}|${limit}`;
    const hit = addressCache.get(key);
    if (hit) return { suggestions: hit };

    // A filled city scopes street suggestions to that city; an empty city
    // searches the whole country. Upstream failures degrade to [] (logged).
    const scopedQuery = cityRaw ? `${query} ${cityRaw}` : query;
    let suggestions: AddressSuggestion[] = [];
    try {
      if (code === "FR") {
        const url =
          `https://api-adresse.data.gouv.fr/search/?` +
          `q=${encodeURIComponent(scopedQuery)}&limit=${limit}&autocomplete=1`;
        suggestions = mapBan(await fetchJson(url), limit);
      } else {
        const url =
          `https://photon.komoot.io/api/?q=${encodeURIComponent(scopedQuery)}` +
          `&limit=${limit}&lang=en`;
        suggestions = mapPhoton(await fetchJson(url), limit, code === "IE", cityRaw);
      }
    } catch (err) {
      req.log.warn({ err }, "address suggest upstream failed, returning []");
      suggestions = [];
    }
    addressCache.set(key, suggestions);
    return { suggestions };
  });
}
