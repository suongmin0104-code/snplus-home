import { get } from "@vercel/blob";

// Keep the original receipt key for image, usage, uploader and amount lookups.
// This private ledger is covered by the existing receipt-value backup rules.
export const assignmentPath = "admin-receipt-values/v1/assignments.json";

export async function readAssignments() {
  const file = await get(assignmentPath, { access: "private", useCache: false });
  if (!file) return { items: [], groups: [] };
  if (!file.stream) throw Error("RECEIPT_ASSIGNMENTS_UNAVAILABLE");
  const data = await new Response(file.stream).json();
  if (data.version !== 1 || !Array.isArray(data.items) || !Array.isArray(data.groups)) {
    throw Error("RECEIPT_ASSIGNMENTS_INVALID");
  }
  return data;
}

export function indexAssignments({ items, groups }, canonical) {
  const edits = new Map();
  const destinations = new Set();
  for (const row of items) {
    if (!row.key || !row.entry || edits.has(row.key) ||
        (row.amount !== undefined && (!Number.isSafeInteger(row.amount) || row.amount <= 0))) {
      throw Error("RECEIPT_ASSIGNMENT_INVALID");
    }
    const entry = canonical(row.entry);
    edits.set(row.key, { entry, amount: row.amount });
    destinations.add(row.key.slice(0,10) + "/" + entry);
  }

  // The accounting group is used for totals only. A calendar day continues
  // to list the receipts of its own job, even if two jobs fall on that day.
  const expenseIds = new Map(), labels = new Map();
  for (const { members, title } of groups) {
    const ids = new Set(members.map(canonical));
    const id = canonical(members[0]);
    if (!id || !title) throw Error("RECEIPT_GROUP_INVALID");
    for (const member of ids) {
      if (expenseIds.has(member) || member === "outing" || member === "factory") throw Error("RECEIPT_GROUP_CONFLICT");
      expenseIds.set(member, id);
    }
    labels.set(id, { title, count: ids.size });
  }
  return {
    edits, labels,
    receives: (day, id) => destinations.has(day + "/" + id),
    expenseId: id => expenseIds.get(id) || id
  };
}
