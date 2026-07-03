// Pure helpers for displaying cache freshness and stats.
// No DOM or Dexie dependencies, so it is unit-testable with `node --test`.

export function formatCacheAge(msAgo) {
  if (!Number.isFinite(msAgo) || msAgo < 0) msAgo = 0;
  const minutes = Math.floor(msAgo / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}

// entries: raw rows from db.cache.toArray() — [{key, results, timestamp}, ...]
export function summarizeCache(entries) {
  const list = Array.isArray(entries) ? entries : [];
  let approxBytes = 0;
  let oldestTimestamp = null;
  for (const entry of list) {
    try {
      approxBytes += JSON.stringify(entry).length;
    } catch {
      // non-serializable entry — ignore its size
    }
    if (
      typeof entry.timestamp === "number" &&
      (oldestTimestamp === null || entry.timestamp < oldestTimestamp)
    ) {
      oldestTimestamp = entry.timestamp;
    }
  }
  return { count: list.length, approxBytes, oldestTimestamp };
}
