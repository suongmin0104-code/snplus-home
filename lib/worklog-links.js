import { list } from "@vercel/blob";

export const ENTRY_ROOT = "admin-worklog/entries/";
export const JOIN_ROOT = ENTRY_ROOT + "joined/";

// A joined schedule is published by creating one new private document. Both
// former schedules remain intact. Receipt keys and amount corrections always
// keep their original paths, including their original upload times.
export function indexWorklogs(blobs) {
  const aliases = new Map();
  const joined = new Map();
  for (const { pathname } of blobs) {
    if (!pathname.startsWith(JOIN_ROOT)) continue;
    const match = /^([a-zA-Z0-9_-]{8,80})\.([a-zA-Z0-9_-]{8,80})\.json$/.exec(pathname.slice(JOIN_ROOT.length));
    if (!match) continue;
    const [, source, target] = match;
    if (source === target || [source, target].some(id => aliases.has(id) || joined.has(id))) {
      throw Error("WORKLOG_LINK_CONFLICT");
    }
    aliases.set(source, target);
    joined.set(target, pathname);
  }
  const canonical = id => aliases.get(id) || id;
  const path = id => aliases.has(id) ? null : joined.get(id) || ENTRY_ROOT + id + ".json";
  function activeId(pathname) {
    if (!pathname.startsWith(ENTRY_ROOT) || !pathname.endsWith(".json")) return null;
    const id = pathname.slice(0, -5).split(/[/.]/).pop();
    return path(id) === pathname ? id : null;
  }
  return { canonical, path, activeId, joined };
}

async function loadWorklogLinks() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: JOIN_ROOT, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return indexWorklogs(blobs);
}

// Concurrent photos and summaries can share the same in-flight path lookup.
// Do not cache schedule content, authorization or failed reads here.
let pending;
export function worklogLinks() {
  if (!pending) pending = loadWorklogLinks().finally(() => { pending = null; });
  return pending;
}
