// A small, boring cache in front of the project scan.
//
// The scan reads up to 1000 issues (10 requests, 3-4 seconds). The same person reloading
// the page, or pressing confirm on a pair, should not pay that again within a few minutes.
// Only the result is cached, never the issues: the entry is a few kilobytes.

export const CACHE_TTL_MS = 5 * 60 * 1000;

/** For tests and for the Forge runtime alike: anything with get/set/del works. */
export function createMemoryCache() {
  const store = new Map();
  return {
    async get(key) {
      const hit = store.get(key);
      if (!hit) return null;
      if (Date.now() - hit.at > CACHE_TTL_MS) {
        store.delete(key);
        return null;
      }
      return hit.value;
    },
    async set(key, value) {
      store.set(key, { at: Date.now(), value });
    },
    async del(key) {
      store.delete(key);
    },
    size: () => store.size,
  };
}

export function cacheKey(projectKey) {
  return `clusters:${String(projectKey || '').toUpperCase()}`;
}
