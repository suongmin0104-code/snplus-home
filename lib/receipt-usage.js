import { randomUUID } from "node:crypto";
import { get, put } from "@vercel/blob";

// One private document per month, indexed by the original (pre-merge) photo key.
// Reading a month never requires a separate request for each receipt.
const fileFor = month => "admin-receipt-usage/v1/" + month + ".json";
const blank = { usage: "", memo: "", usageRevision: "" };

export function normalizeUsage(input) {
  if (!input || typeof input.usage !== "string" || typeof input.memo !== "string") return null;
  const usage = input.usage.trim().normalize("NFC");
  const memo = input.memo.trim().normalize("NFC");
  if (usage.length > 40 || memo.length > 160 || /[\x00-\x1f\x7f]/.test(usage + memo)) return null;
  return { usage, memo };
}

async function readMonth(path) {
  const file = await get(path, { access: "private", useCache: false });
  if (!file) return { records: {}, etag: null };
  if (!file.stream) throw Error("USAGE_UNAVAILABLE");
  const records = await new Response(file.stream).json();
  if (!records || typeof records !== "object" || Array.isArray(records)) throw Error("USAGE_INVALID");
  return { records, etag: file.blob?.etag };
}

function publicUsage(record = blank) {
  const { usage, memo, usageRevision } = record;
  return { usage, memo, usageRevision };
}

export async function fillUsage(rows) {
  if (!rows.length) return;
  const { records } = await readMonth(fileFor(rows[0].key.slice(0, 7)));
  for (const row of rows) Object.assign(row, publicUsage(records[row.key]));
}

export async function saveUsage(key, data, expected, actor) {
  const path = fileFor(key.slice(0, 7));
  const record = { ...data, actor, time: new Date().toISOString(), usageRevision: randomUUID() };
  let month = await readMonth(path);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { records, etag } = month;
    const previous = records[key] || blank;
    if (previous.usage === data.usage && previous.memo === data.memo) return publicUsage(previous);
    if (previous.usageRevision !== expected) return null;
    if (etag !== null && !etag) throw Error("USAGE_VERSION_UNAVAILABLE");
    records[key] = record;
    try {
      await put(path, JSON.stringify(records), {
        access: "private", contentType: "application/json", addRandomSuffix: false,
        allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {})
      });
      return publicUsage(record);
    } catch (error) {
      // Another receipt in this month may have changed. Merge only on a fresh version.
      month = await readMonth(path);
      if (month.records[key]?.usageRevision === record.usageRevision) return publicUsage(record);
      if (attempt === 3 || month.etag === etag) throw error;
    }
  }
}
