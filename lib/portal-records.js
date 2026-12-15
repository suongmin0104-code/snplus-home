// Call only after permission checks and a fresh private listing. Never use for
// sessions, user permissions or reads that are part of a write transaction.
const recent = new Map();
const inflight = new Map();
const maxBytes = 12 * 1024 * 1024;
let bytes = 0;

function drop(key) {
  const entry = recent.get(key);
  if (entry) bytes -= entry.size;
  recent.delete(key);
}

export async function listedRecord(blob, read) {
  if (!blob.etag || !blob.pathname) return read();
  const key = JSON.stringify([blob.url || "", blob.pathname, blob.etag, blob.uploadedAt || ""]);
  const hit = recent.get(key);
  if (hit && hit.until > Date.now()) {
    recent.delete(key);
    recent.set(key, hit);
    return JSON.parse(hit.json);
  }
  drop(key);
  if (!inflight.has(key)) {
    const request = Promise.resolve().then(read).then(value => {
      if (value == null) return null;
      const json = JSON.stringify(value);
      const size = (key.length + json.length) * 2;
      if (size <= 256 * 1024) {
        while (recent.size >= 3000 || bytes + size > maxBytes) drop(recent.keys().next().value);
        recent.set(key, { json, size, until: Date.now() + 120000 });
        bytes += size;
      }
      return json;
    }).finally(() => inflight.delete(key));
    inflight.set(key, request);
  }
  const json = await inflight.get(key);
  return json === null ? null : JSON.parse(json);
}

// A free slot starts the next read immediately, while preserving list order.
export async function mapLimited(items, read, limit = 24) {
  const result = new Array(items.length);
  let next = 0, stopped = false;
  async function worker() {
    while (!stopped && next < items.length) {
      const i = next++;
      try { result[i] = await read(items[i]); }
      catch (error) { stopped = true; throw error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, limit) }, worker));
  return result;
}
