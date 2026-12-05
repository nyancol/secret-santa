/** Suggestion shape shared by the BAN/Photon mappers and the TTL cache. */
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

/** Small TTL cache with oldest-first eviction (no cliff). Testable via ctor. */
export class AddressCache {
  private store = new Map<string, CacheEntry>();

  constructor(
    private maxEntries = 200,
    private ttlMs = 60_000,
    private now: () => number = () => Date.now(),
  ) {}

  get(key: string): AddressSuggestion[] | null {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (this.now() > hit.expires) {
      this.store.delete(key);
      return null;
    }
    return hit.data;
  }

  set(key: string, data: AddressSuggestion[]): void {
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value as string | undefined;
      if (!oldest) break;
      this.store.delete(oldest);
    }
    this.store.set(key, { expires: this.now() + this.ttlMs, data });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

/** Shared instance used by the suggest route. */
export const addressCache = new AddressCache();

export function clearAddressCache(): void {
  addressCache.clear();
}
