import { randomUUID } from "node:crypto";
import { get, list, put } from "@vercel/blob";
import { listedRecord, mapLimited } from "./portal-records.js";

// Original monthly files remain read-only. Each new daily snapshot is created
// once, in the same private backup tree, keyed by the unmodified receipt paths.
const root = "admin-receipt-usage/v1/";
const blank = { usage: "", memo: "", usageRevision: "" };

export function normalizeUsage(input) {
  if (!input || typeof input.usage !== "string" || typeof input.memo !== "string") return null;
  const usage = input.usage.trim().normalize("NFC");
  const memo = input.memo.trim().normalize("NFC");
  if (usage.length > 40 || memo.length > 160 || /[\x00-\x1f\x7f]/.test(usage + memo)) return null;
  return { usage, memo };
}

function failure(stage, cause) {
  return Object.assign(new Error("RECEIPT_USAGE_" + stage, { cause }), { stage });
}

async function readDocument(path, optional = false) {
  const file = await get(path, { access: "private", useCache: false });
  if (!file && optional) return {};
  if (!file?.stream) throw failure("READ");
  const data = await new Response(file.stream).json();
  if (!data || typeof data !== "object" || Array.isArray(data)) throw failure("READ");
  return data;
}

// Day and month queries both stay bounded by the number of relevant dates.
// Never use the listing order, the server clock, or a download ETag as a version.
async function loadDays(days) {
  const month = days[0].slice(0, 7);
  const prefix = root + (days.length === 1 ? days[0] + "/" : month + "-");
  const latest = new Map();
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    for (const file of page.blobs) {
      const match = /^(\d{4}-\d{2}-\d{2})\/(\d{10})\.json$/.exec(file.pathname.slice(root.length));
      if (!match) continue;
      const [, day, version] = match;
      if (Number(version) > (latest.get(day)?.version || 0)) latest.set(day, { file, version: Number(version) });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  const snapshots = new Map();
  let legacy;
  await mapLimited(days, async day => {
    const active = latest.get(day);
    if (active) {
      const { file, version } = active;
      const records = await listedRecord(file, () => readDocument(file.pathname));
      snapshots.set(day, { version, records });
    } else {
      legacy ??= readDocument(root + month + ".json", true);
      const entries = Object.entries(await legacy).filter(([key]) => key.startsWith(day + "/"));
      snapshots.set(day, { version: 0, records: Object.fromEntries(entries) });
    }
  });
  return snapshots;
}

function publicUsage(record = blank) {
  const { usage, memo, usageRevision } = record;
  return { usage, memo, usageRevision };
}

export async function fillUsage(rows) {
  if (!rows.length) return;
  const days = [...new Set(rows.map(row => row.key.slice(0, 10)))];
  const snapshots = await loadDays(days);
  for (const row of rows) {
    const { records } = snapshots.get(row.key.slice(0, 10));
    Object.assign(row, publicUsage(records[row.key]));
  }
}

// A lost response may mean the write succeeded. Check that exact version before
// retrying. A concurrent writer may also have claimed the same version.
async function publish(path, records) {
  const body = JSON.stringify(records);
  let created = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let writeError;
    if (!created) {
      try {
        await put(path, body, {
          access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false
        });
        created = true;
      } catch (error) {
        writeError = error;
      }
    }
    try {
      const stored = await readDocument(path);
      if (created && JSON.stringify(stored) !== body) throw failure("VERIFY");
      return stored;
    } catch (error) {
      if (attempt) throw writeError ? failure("WRITE", writeError) : failure("VERIFY", error);
    }
  }
}

export async function saveUsage(key, data, expected, actor) {
  const day = key.slice(0, 10);
  const record = { ...data, actor, time: new Date().toISOString(), usageRevision: randomUUID() };
  let snapshot;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      snapshot = (await loadDays([day])).get(day);
      break;
    } catch (error) {
      if (attempt) throw failure("READ", error);
    }
  }
  let { records, version } = snapshot;
  for (let attempt = 0; ; attempt++) {
    const previous = records[key] || blank;
    if (previous.usage === data.usage && previous.memo === data.memo) return publicUsage(previous);
    if (previous.usageRevision !== expected) return null;
    if (attempt === 6) throw failure("BUSY");
    const path = root + day + "/" + String(++version).padStart(10, "0") + ".json";
    records = await publish(path, { ...records, [key]: record });
    const saved = records[key];
    if (saved?.usageRevision === record.usageRevision) {
      if (saved.usage !== data.usage || saved.memo !== data.memo) throw failure("VERIFY");
      return publicUsage(saved);
    }
    // Rebase an unrelated edit on the winning snapshot. A stale edit to the
    // same receipt is rejected by the revision check above.
  }
}
