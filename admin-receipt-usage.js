const presets = ["숙박", "주유", "식대", "간식", "통행료", "주차비", "교통비", "운반비", "자재비", "공구비", "소모품", "기타"];
export const usageLabel = value => value || "사용내역 미입력";

export function usageGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    const name = row.usage || "";
    if (!groups.has(name)) groups.set(name, { name, count: 0, total: 0, missing: 0 });
    const group = groups.get(name);
    group.count++;
    if (!row.amount) group.missing++;
    group.total += row.amount;
  }
  return [...groups.values()].sort((a,b) => b.total - a.total || a.name.localeCompare(b.name,"ko"));
}

export function usageFields(container, summary) {
  const host = container.querySelector(".usage-fields");
  host.append(document.getElementById("bill-fields").content.cloneNode(true));
  const options = host.querySelector(".usage-options");
  const usage = host.querySelector('[name="usage"]');
  const memo = host.querySelector('[name="memo"]');
  const read = () => ({ usage: usage.value.trim().normalize("NFC"), memo: memo.value.trim().normalize("NFC") });
  function sync() {
    const value = read();
    for (const button of options.children) button.setAttribute("aria-pressed", String(button.textContent === value.usage));
    if (summary) summary.textContent = value.usage || (value.memo ? "메모 입력됨" : "선택 또는 직접 입력");
  }
  function choose(value) {
    usage.value = value;
    sync();
  }
  host.querySelector(".usage-clear").onclick = () => choose("");
  for (const preset of presets) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = preset;
    button.onclick = () => choose(preset);
    options.append(button);
  }
  host.addEventListener("input", sync);
  function set(row = {}) {
    usage.value = row.usage || "";
    memo.value = row.memo || "";
    sync();
  }
  set();
  return { set, read };
}

export function usageSummary(parent, row, onEdit) {
  const summary = document.createElement(row.canFill ? "button" : "div");
  summary.className = "usage-summary";
  if (row.canFill) {
    summary.type = "button";
    summary.onclick = onEdit;
    summary.setAttribute("aria-controls","bill-usage-editor");
  }
  const tag = document.createElement("span");
  tag.className = row.usage ? "usage-label" : "usage-label is-empty";
  tag.textContent = row.usagePending ? "사용내역 저장 필요" : usageLabel(row.usage);
  summary.append(tag);
  if (row.memo) {
    const note = document.createElement("span");
    note.className = "usage-note";
    note.textContent = row.memo;
    summary.append(note);
  }
  if (!row.canFill) {
    const hint = document.createElement("small");
    hint.textContent = "등록자·계정 관리자만 수정 가능";
    summary.append(hint);
  }
  parent.append(summary);
}
