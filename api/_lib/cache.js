// In-process TTL cache with in-flight promise deduplication for warm serverless instances.
const entries = new Map();
const pending = new Map();

export async function cached(key, ttlMs, loader) {
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && hit.until > now) return hit.value;
  if (pending.has(key)) return pending.get(key);
  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      entries.set(key, { value, until: Date.now() + ttlMs });
      pending.delete(key);
      return value;
    })
    .catch((err) => {
      pending.delete(key);
      throw err;
    });
  pending.set(key, promise);
  return promise;
}

export function invalidate(key) {
  entries.delete(key);
}

export function invalidatePrefix(prefix) {
  for (const key of entries.keys()) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}
