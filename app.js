import { makeZip, readZipFile } from "./zip.js";
import { createCultivation, cultivationState, normalizeProgress } from "./cultivation.js";
import { localDate, scoreJournal } from "./journal.js";

const $ = (id) => document.getElementById(id);
const siteBase = new URL("./", location.href);
const namespace = "life-in-progress/v1" + siteBase.pathname;
const recordsKey = namespace + "records";
const pinKey = namespace + "pin";
const categories = {
  recreation: { label: "娱乐休闲", color: "#a77929" },
  academia: { label: "学术与工作", color: "#46684d" },
  health: { label: "健康与运动", color: "#518286" },
  side_quests: { label: "兴趣与探索", color: "#866a91" },
  daily_life: { label: "日常生活", color: "#ad6750" },
};
const thresholds = [0, 5, 15, 35, 70];
const labels = { private: "仅自己", summary: "仅公开汇总", public: "公开全文" };
let publicEntries = [];
let publicTotals = {};
let publicLoadFailed = false;
let editingId = null;
let ownerMode = false;

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function option(select, value, label) {
  select.append(new Option(label, value));
}

function json(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

function parse(text) {
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1"));
}

function documentEntries(doc) {
  if (doc?.version !== 1 || !Array.isArray(doc.entries)) throw new Error("需要 version 为 1 和 entries 数组。");
  return doc.entries;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function entryFrom(raw, mode) {
  if (!raw || !["activity", "journal", "summary", "plan"].includes(raw.kind) || !validDate(raw.date)) {
    throw new Error("请填写有效日期和记录类型。");
  }
  const visibility = mode === "import" ? "private" : raw.visibility;
  if (!Object.hasOwn(labels, visibility) || (visibility === "summary" && raw.kind !== "activity") || (raw.kind === "plan" && visibility !== "private")) {
    throw new Error("可见性无效。只有活动可以仅公开汇总。");
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const notes = raw.notes ?? "";
  if (!title || title.length > 120 || typeof notes !== "string" || notes.length > 20000) {
    throw new Error("标题须为 1 到 120 个字符，正文最多 20000 个字符。");
  }
  if (raw.kind === "summary" && !notes.trim()) throw new Error("当日小结须填写正文。");
  const entry = { kind: raw.kind, date: raw.date, title, notes, visibility };
  if (raw.kind === "activity") {
    if (!Object.hasOwn(categories, raw.category) || ![0.5, 1, 2, 3].includes(raw.effort)) {
      throw new Error("活动须填写有效分类和 0.5、1、2 或 3 XP。");
    }
    const minutes = raw.minutes ?? null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) {
      throw new Error("分钟数须为 0 到 1440 的整数，也可以留空。");
    }
    Object.assign(entry, { category: raw.category, effort: raw.effort, minutes });
  }
  if (raw.kind === "plan") {
    if (!Object.hasOwn(categories, raw.category)) throw new Error("计划须填写有效分类。");
    entry.category = raw.category;
  }
  if (raw.kind === "activity" && mode !== "public" && raw.planned_title != null) {
    if (typeof raw.planned_title !== "string" || raw.planned_title.length > 120) {
      throw new Error("对应计划标题须为 120 个字符以内的文字。");
    }
    if (raw.planned_title.trim()) entry.planned_title = raw.planned_title.trim();
  }
  if (mode !== "public") {
    if (mode === "restore" && (typeof raw.id !== "string" || !raw.id || raw.id.length > 100)) {
      throw new Error("备份缺少有效记录编号。");
    }
    entry.id = mode === "restore" ? raw.id : crypto.randomUUID();
  }
  return entry;
}

function entriesFrom(doc, mode) {
  const ids = new Set();
  return documentEntries(doc).map((raw, index) => {
    try {
      if (mode === "public" && raw?.visibility !== "public") throw new Error("公开文件含有私人记录。");
      const entry = entryFrom(raw, mode);
      if (mode === "restore") {
        if (ids.has(entry.id)) throw new Error("备份存在重复记录编号。");
        ids.add(entry.id);
      }
      return entry;
    } catch (error) {
      throw new Error(`第 ${index + 1} 条：${error.message}`);
    }
  });
}

function readBook(saved = localStorage.getItem(recordsKey)) {
  const document = saved ? parse(saved) : { version: 1, entries: [] };
  return { entries: entriesFrom(document, "restore"), progress: normalizeProgress(document.progress) };
}

function readRecords(saved = localStorage.getItem(recordsKey)) {
  return readBook(saved).entries;
}

function makeSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0] || 1;
}

function saveRecords(entries, progress = readBook().progress) {
  localStorage.setItem(recordsKey, json({ version: 1, entries, progress }));
}

function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}

function safeAction(action) {
  return async (event) => {
    try {
      await action(event);
    } catch (error) {
      status(error.message, true);
    }
  };
}

function renderStats(container, entries, totals, points) {
  let total = 0;
  container.replaceChildren();
  for (const [category, theme] of Object.entries(categories)) {
    const activities = entries.filter((item) => item.kind === "activity" && item.category === category);
    const xp = activities.reduce((sum, item) => sum + points.get(item), totals[category]?.xp ?? 0);
    const minutes = activities.reduce((sum, item) => sum + (item.minutes ?? 0), totals[category]?.minutes ?? 0);
    total += xp;
    const level = thresholds.findLastIndex((threshold) => xp >= threshold);
    const next = thresholds[level + 1];
    const card = element("article", undefined, "stat");
    card.style.setProperty("--accent", theme.color);
    const label = element("span", undefined, "label");
    label.append(element("span", undefined, "dot"), theme.label);
    const progress = element("progress");
    progress.setAttribute("aria-label", theme.label + "等级进度");
    progress.max = next === undefined ? 1 : next - thresholds[level];
    progress.value = next === undefined ? 1 : xp - thresholds[level];
    const time = (totals[category]?.minutes != null || activities.some((item) => item.minutes !== null)) ? ` · ${minutes} 分钟` : "";
    card.append(label, element("strong", `Lv. ${level + 1}`), progress, element("small", `${xp} XP${time}`));
    container.append(card);
  }
  return total;
}

function selectView(view) {
  for (const name of ["cultivation", "journal", "progress"]) {
    $(name).hidden = name !== view;
    $("nav-" + name).setAttribute("aria-pressed", String(name === view));
  }
  if (view === "journal") renderAll();
  if (view === "cultivation") game.present();
}

function entryActions(entry) {
  const actions = element("div", undefined, "entry-actions");
  const editButton = element("button", "编辑", "quiet");
  editButton.type = "button";
  editButton.addEventListener("click", safeAction(() => edit(entry)));
  const removeButton = element("button", "删除", "quiet");
  removeButton.type = "button";
  removeButton.addEventListener("click", safeAction(() => remove(entry)));
  actions.append(editButton, removeButton);
  return actions;
}

function dailyCard(entry, score, owner) {
  const card = element("article", undefined, "entry");
  const line = element("div", undefined, "entry-line");
  const details = [];
  if (entry.category) details.push(categories[entry.category].label);
  if (entry.kind === "activity") {
    const xp = score.points.get(entry);
    details.push(`+${xp} XP`);
    if (xp > entry.effort) details.push("计划完成 +1 已计入");
    if (entry.minutes !== null) details.push(`${entry.minutes} 分钟`);
  }
  if (entry.kind === "journal") details.push("日记");
  if (entry.kind === "plan") details.push(score.completed.has(entry) ? "已完成" : "待完成");
  if (owner && entry.kind !== "plan") details.push(labels[entry.visibility]);
  line.append(element("h4", entry.title), element("span", details.join(" · "), "meta"));
  if (owner) line.append(entryActions(entry));
  card.append(line);
  if (entry.notes) card.append(element("p", entry.notes));
  return card;
}

function renderDaily(entries, score) {
  const current = $("journal-date");
  const dates = [...new Set(entries.map((entry) => entry.date))].sort();
  if (!validDate(current.value)) {
    current.value = dates.filter((date) => date <= localDate()).at(-1) ?? localDate();
  }
  const today = entries.filter((entry) => entry.date === current.value);
  $("earlier-date").disabled = !dates.some((date) => date < current.value);
  $("later-date").disabled = !dates.some((date) => date > current.value);
  const previous = today.filter((entry) => entry.kind !== "summary");
  const summaries = today.filter((entry) => entry.kind === "summary");
  const summaryPanel = $("daily-summary");
  summaryPanel.replaceChildren(element("h4", "当日小结"));
  if (summaries.length) {
    for (const entry of summaries) {
      const line = element("div", undefined, "entry-line");
      line.append(element("strong", entry.title));
      if (ownerMode) line.append(entryActions(entry));
      summaryPanel.append(line, element("p", entry.notes));
    }
  } else {
    const activities = today.filter((entry) => entry.kind === "activity");
    const xp = activities.reduce((sum, entry) => sum + score.points.get(entry), 0);
    const planned = activities.filter((entry) => score.points.get(entry) > entry.effort).length;
    const kinds = [...new Set(activities.map((entry) => categories[entry.category].label))];
    const summary = activities.length
      ? `完成 ${activities.length} 项活动，涵盖${kinds.join("、")}，获得 ${xp} XP${planned ? `，其中 ${planned} 项来自计划` : ""}。`
      : "当天暂无活动小结。";
    summaryPanel.append(element("p", summary, "muted"));
  }
  $("daily-feed").replaceChildren(...(previous.length
    ? previous.map((entry) => dailyCard(entry, score, ownerMode))
    : [element("p", ownerMode ? "这天还没有记录。" : "这天还没有公开记录。", "empty")]));
  $("journal-mode").textContent = ownerMode ? "作者视图" : "公开记录";
  const tomorrow = localDate(1);
  $("tomorrow-panel").hidden = !ownerMode;
  $("tomorrow-date").textContent = ownerMode ? tomorrow : "";
  const plans = ownerMode ? entries.filter((entry) => entry.kind === "plan" && entry.date === tomorrow) : [];
  $("plan-feed").replaceChildren(...(plans.length
    ? plans.map((entry) => dailyCard(entry, score, true))
    : [element("p", "通过 AI 导入明天想做的事。完成同日计划额外加 1 XP。", "empty")]));
}

function renderAll(animate = false) {
  const book = ownerMode ? readBook() : { entries: publicEntries, progress: null };
  const score = scoreJournal(book.entries);
  const displayXp = renderStats($("public-stats"), book.entries, ownerMode ? {} : publicTotals, score.points);
  $("public-total").textContent = !ownerMode && publicLoadFailed ? "公开统计暂不可用" : `${ownerMode ? "累计记录" : "公开累计"} · ${displayXp} XP`;
  renderDaily(book.entries, score);
  game.update(displayXp, book.progress, animate);
}

function moveDate(direction) {
  const entries = ownerMode ? readRecords() : publicEntries;
  const current = $("journal-date").value;
  const dates = [...new Set(entries.map((entry) => entry.date))].sort();
  const next = direction < 0 ? dates.filter((date) => date < current).at(-1) : dates.find((date) => date > current);
  if (next) $("journal-date").value = next;
  renderAll();
}

function resetEditor() {
  editingId = null;
  $("editor").reset();
  $("edit-panel").hidden = true;
  $("import-panel").hidden = false;
  $("manage-panel").hidden = false;
}

function edit(entry) {
  if (!ownerMode) return;
  editingId = entry.id;
  $("edit-panel").hidden = false;
  $("import-panel").hidden = true;
  $("manage-panel").hidden = true;
  $("date").value = entry.date;
  $("entry-title").value = entry.title;
  $("notes").value = entry.notes;
  $("category-field").hidden = !entry.category;
  if (entry.category) $("category").value = entry.category;
  $("activity-fields").hidden = entry.kind !== "activity";
  if (entry.kind === "activity") {
    $("effort").value = String(entry.effort);
    $("minutes").value = entry.minutes ?? "";
    $("planned-title").value = entry.planned_title ?? "";
  }
  $("visibility").replaceChildren();
  for (const [value, label] of Object.entries(labels)) {
    if (entry.kind === "plan" && value !== "private") continue;
    if (value !== "summary" || entry.kind === "activity") option($("visibility"), value, label);
  }
  $("visibility").value = entry.visibility;
  status("");
  $("studio").showModal();
  $("entry-title").focus();
}

function remove(entry) {
  if (!ownerMode || !confirm(`删除「${entry.title}」？`)) return;
  saveRecords(readRecords().filter((item) => item.id !== entry.id));
  renderAll();
}

function saveEntry(event) {
  event.preventDefault();
  if (!ownerMode || !editingId) return;
  const entries = readRecords();
  const prior = entries.findIndex((previous) => previous.id === editingId);
  if (prior < 0) throw new Error("这条记录已在另一个标签页移除。");
  const entry = entryFrom({
    id: editingId, kind: entries[prior].kind, date: $("date").value, title: $("entry-title").value,
    notes: $("notes").value, visibility: $("visibility").value, category: $("category").value,
    effort: Number($("effort").value), minutes: $("minutes").value === "" ? null : Number($("minutes").value),
    planned_title: $("planned-title").value,
  }, "restore");
  entries[prior] = entry;
  saveRecords(entries);
  $("journal-date").value = entry.date;
  renderAll();
  $("studio").close();
}

function download(filename, content, mime = "application/json") {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function publicSnapshot(records) {
  const entries = [];
  const totals = {};
  for (const record of records) {
    if (record.kind === "plan") continue;
    if (record.visibility === "public") {
      const { id, planned_title, ...entry } = record;
      entries.push(entry);
    } else if (record.visibility === "summary") {
      const total = totals[record.category] ??= { xp: 0, minutes: null };
      total.xp += record.effort;
      if (record.minutes !== null) total.minutes = (total.minutes ?? 0) + record.minutes;
    }
  }
  return { version: 1, entries, totals };
}

function previewImport() {
  if (!ownerMode) return;
  clearImport();
  const imported = entriesFrom(parse($("import-text").value), "import");
  if (!imported.length) throw new Error("没有可导入的记录。");
  const original = localStorage.getItem(recordsKey);
  const records = readRecords(original);
  const groupId = (entry) => entry.date + (entry.kind === "plan" ? ":plan" : ":log");
  const byDate = (entries) => {
    const groups = new Map();
    for (const entry of entries) {
      const key = groupId(entry);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    return groups;
  };
  const fingerprint = ({ id, visibility, ...content }) => JSON.stringify(content);
  const unique = new Map(imported.map((entry) => [fingerprint(entry), entry]));
  const incoming = byDate(unique.values());
  const existing = byDate(records);
  const overwrite = new Map();
  const review = $("import-review");
  const days = new Set(imported.map((entry) => entry.date)).size;
  review.append(element("p", `预览 ${days} 天、${unique.size} 条内容。新条目默认仅自己可见。`));
  const conflicts = element("fieldset");
  conflicts.append(element("legend", "日期重叠"));
  conflicts.append(element("p", "默认保留旧版本。勾选后，用本次文件替换该日对应的日录或计划。"));
  for (const [key, group] of [...incoming].sort(([a], [b]) => a.localeCompare(b))) {
    const old = existing.get(key);
    if (!old) continue;
    const [date, scope] = key.split(":");
    const label = element("label", undefined, "import-conflict");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    overwrite.set(key, checkbox);
    label.append(checkbox, `覆盖 ${date} 的${scope === "plan" ? "计划" : "日录"}（已有 ${old.length} 条，上传 ${group.length} 条）`);
    conflicts.append(label);
    const details = element("details");
    details.append(element("summary", "查看已有内容"));
    const titles = element("ul");
    for (const entry of old) titles.append(element("li", entry.title));
    details.append(titles);
    conflicts.append(details);
  }
  if (overwrite.size) review.append(conflicts);
  const list = element("ul");
  for (const entry of [...unique.values()].slice(0, 30)) {
    const label = entry.category ? categories[entry.category].label : entry.kind === "summary" ? "小结" : "日记";
    const type = entry.kind === "plan" ? "计划 · " : "";
    list.append(element("li", `${entry.date} · ${type}${entry.title} · ${label}`));
  }
  review.append(list);
  if (unique.size > 30) review.append(element("p", "此处显示前 30 条，确认时会处理整批。"));
  const save = element("button", "确认导入", "primary");
  save.type = "button";
  save.addEventListener("click", safeAction(() => {
    if (!ownerMode) return;
    if (localStorage.getItem(recordsKey) !== original) {
      clearImport();
      throw new Error("预览后记录发生了变化，请重新预览并确认日期。");
    }
    const replaced = new Set([...overwrite].filter(([, checkbox]) => checkbox.checked).map(([key]) => key));
    const next = records.filter((entry) => !replaced.has(groupId(entry)));
    const accepted = [];
    for (const [key, entries] of incoming) {
      if (existing.has(key) && !replaced.has(key)) continue;
      const previous = new Map((existing.get(key) ?? []).map((entry) => [fingerprint(entry), entry]));
      for (const entry of entries) accepted.push(previous.get(fingerprint(entry)) ?? entry);
    }
    if (accepted.length) {
      const change = scoreJournal([...next, ...accepted]).xp - scoreJournal(records).xp;
      saveRecords([...next, ...accepted]);
      const latest = accepted.filter((entry) => entry.kind !== "plan").map((entry) => entry.date).sort().at(-1);
      if (latest) $("journal-date").value = latest;
      if (change > 0) selectView("cultivation");
      renderAll(change > 0);
      status(`已导入 ${accepted.length} 条${replaced.size ? `，覆盖 ${replaced.size} 组` : ""}${change > 0 ? ` · 记录 +${change} XP` : ""}。`);
    } else {
      status("已保留原有内容。");
    }
    $("import-text").value = "";
    clearImport();
  }));
  review.append(save);
  review.hidden = false;
  status("");
}

function clearImport() {
  $("import-file").value = "";
  $("import-review").hidden = true;
  $("import-review").replaceChildren();
}

async function loadImportFile(event) {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  $("import-review").hidden = true;
  $("import-review").replaceChildren();
  if (file.size > 25 * 1024 * 1024) {
    input.value = "";
    throw new Error("JSON 文件超过 25 MB。");
  }
  const content = await file.text();
  if (input.files[0] !== file || !$("studio").open) return;
  $("import-text").value = content;
  previewImport();
}

async function fetchSite(path) {
  const response = await fetch(new URL(path, siteBase), { cache: "no-store" });
  if (!response.ok) throw new Error(`无法读取 ${path}。`);
  return response;
}

const sourceFiles = [
  "index.html", "style.css", "app.js", "journal.js", "cultivation.js", "zip.js",
  "mountains.webp", "mountains-small.webp", "ai-guide.md", "entry-schema.json", "README.md",
];

function backupJson(book = readBook()) {
  return json({ version: 1, exported_at: new Date().toISOString(), ...book });
}

function csv(entries) {
  const columns = ["date", "kind", "category", "title", "minutes", "effort", "visibility", "planned_title", "notes"];
  const escape = (value) => {
    const text = String(value ?? "");
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + [columns.join(","), ...entries.map((entry) => columns.map((key) => escape(entry[key])).join(","))].join("\r\n");
}

async function backup() {
  const button = $("backup");
  button.disabled = true;
  try {
    const book = readBook();
    const { entries } = book;
    const files = {
      "backup.json": backupJson(book),
      "records.csv": csv(entries),
      "site/.nojekyll": "",
      "site/public.json": json(publicSnapshot(entries)),
    };
    await Promise.all(sourceFiles.map(async (name) => {
      files["site/" + name] = new Uint8Array(await (await fetchSite(name)).arrayBuffer());
    }));
    download(`life-in-progress-backup-${localDate()}.zip`, makeZip(files));
    status("备份已下载，包含当前记录与可部署的网站。");
  } finally {
    button.disabled = false;
  }
}

async function restore(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) throw new Error("备份文件超过 25 MB。");
  const text = file.name.toLowerCase().endsWith(".zip") ? readZipFile(await file.arrayBuffer(), "backup.json") : await file.text();
  if (!ownerMode || !$("studio").open) return;
  const book = readBook(text);
  const { entries, progress } = book;
  if (!confirm(`恢复 ${entries.length} 条记录？这会替换当前浏览器的全部记录。`)) return;
  saveRecords(entries, { ...progress, seed: progress.seed || makeSeed() });
  $("journal-date").value = "";
  resetEditor();
  renderAll();
  status(`已恢复 ${entries.length} 条记录。公开网站可按需重新发布。`);
}

const game = createCultivation({
  $, element,
  markSeen(count) {
    if (!ownerMode) return false;
    const book = readBook();
    if (cultivationState(scoreJournal(book.entries).xp, book.progress).rewards.count !== count) {
      renderAll();
      return false;
    }
    saveRecords(book.entries, { ...book.progress, seenRewards: Math.max(book.progress.seenRewards, count) });
    renderAll();
    return true;
  },
  passTrial(previous) {
    if (!ownerMode) return;
    const book = readBook();
    if (book.progress.trials !== previous || !cultivationState(scoreJournal(book.entries).xp, book.progress).ready) {
      renderAll();
      return;
    }
    saveRecords(book.entries, { ...book.progress, trials: book.progress.trials + 1 });
    renderAll(true);
  },
});

for (const name of ["cultivation", "journal", "progress"]) {
  $("nav-" + name).addEventListener("click", safeAction(() => selectView(name)));
}
for (const [value, theme] of Object.entries(categories)) option($("category"), value, theme.label);
$("journal-date").addEventListener("change", safeAction(() => renderAll()));
$("earlier-date").addEventListener("click", safeAction(() => moveDate(-1)));
$("later-date").addEventListener("click", safeAction(() => moveDate(1)));
$("cancel-edit").addEventListener("click", () => $("studio").close());
$("editor").addEventListener("submit", safeAction(saveEntry));

function openAuthor() {
  if (ownerMode) {
    resetEditor();
    $("studio").showModal();
    return;
  }
  $("pin").value = "";
  $("gate-error").textContent = "";
  try {
    const defined = localStorage.getItem(pinKey) !== null;
    $("gate-hint").textContent = defined ? "输入此浏览器的作者口令。" : "首次打开，请设置此浏览器的作者口令。";
    $("pin").autocomplete = defined ? "current-password" : "new-password";
  } catch {
    $("gate-hint").textContent = "此浏览器禁用了本地存储。";
  }
  $("gate").showModal();
}
$("flower").addEventListener("click", openAuthor);
$("cultivation-add").addEventListener("click", openAuthor);
$("gate-close").addEventListener("click", () => $("gate").close());
$("login").addEventListener("submit", (event) => {
  event.preventDefault();
  const pin = $("pin").value;
  try {
    if (!pin.trim()) throw new Error("请输入口令。");
    const saved = localStorage.getItem(pinKey);
    if (saved !== null && saved !== pin) throw new Error("口令不匹配。");
    const book = readBook();
    if (!book.progress.seed) saveRecords(book.entries, { ...book.progress, seed: makeSeed() });
    if (saved === null) localStorage.setItem(pinKey, pin);
    ownerMode = true;
    $("journal-date").value = "";
    renderAll();
    status("");
    $("gate").close();
    $("studio").showModal();
  } catch (error) {
    ownerMode = false;
    renderAll();
    $("gate-error").textContent = error.message;
  }
});
$("gate").addEventListener("close", () => { $("pin").value = ""; });
$("lock").addEventListener("click", () => $("studio").close());
$("signout").addEventListener("click", () => {
  ownerMode = false;
  $("journal-date").value = "";
  renderAll();
  $("studio").close();
});
$("studio").addEventListener("close", () => {
  resetEditor();
  $("import-text").value = "";
  clearImport();
  status("");
  game.present();
});
window.addEventListener("storage", safeAction((event) => {
  if (event.key === recordsKey && ownerMode) renderAll();
}));

$("import-text").addEventListener("input", clearImport);
$("preview-import").addEventListener("click", safeAction(previewImport));
$("upload-import").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", safeAction(loadImportFile));
$("copy-guide").addEventListener("click", safeAction(async () => {
  const guide = await (await fetchSite("ai-guide.md")).text();
  const dates = `我的本地日期：今天是 ${localDate()}，明天是 ${localDate(1)}。\n\n`;
  const plans = readRecords().filter((entry) => entry.kind === "plan" &&
    entry.date >= localDate(-14) && entry.date <= localDate(1));
  const planLines = plans.map((entry) => `${entry.date} · ${entry.title}`);
  await navigator.clipboard.writeText(dates + guide + (planLines.length
    ? "\n\n我已记录的近期计划标题（只用于匹配，请勿重新生成这些计划）：\n" + planLines.join("\n") + "\n"
    : ""));
  status("录入指令已复制。");
}));
$("publish").addEventListener("click", safeAction(() => {
  const snapshot = publicSnapshot(readRecords());
  const full = snapshot.entries.filter((entry) => entry.visibility === "public").length;
  if (!confirm(`导出 ${full} 条公开全文及 ${readRecords().filter((entry) => entry.visibility === "summary").length} 条仅公开汇总的活动？`)) return;
  download("public.json", json(snapshot));
  status("公开数据已下载。替换 GitHub 仓库根目录的 public.json 后生效。");
}));
$("backup").addEventListener("click", safeAction(backup));
$("export-records").addEventListener("click", safeAction(() => {
  download(`life-in-progress-records-${localDate()}.json`, backupJson());
  status("已下载全部记录（含私人记录和可见性设置）。");
}));
$("restore").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", safeAction(restore));

try {
  const data = await (await fetchSite("public.json")).json();
  const entries = entriesFrom(data, "public");
  const totals = {};
  for (const [category, total] of Object.entries(data.totals ?? {})) {
    if (!Object.hasOwn(categories, category) || typeof total?.xp !== "number" || total.xp < 0 ||
        !Number.isSafeInteger(Math.floor(total.xp)) || total.xp % 0.5 !== 0 ||
        (total.minutes !== null && (!Number.isSafeInteger(total.minutes) || total.minutes < 0))) {
      throw new Error("公开汇总格式无效。");
    }
    totals[category] = { xp: total.xp, minutes: total.minutes };
  }
  publicEntries = entries;
  publicTotals = totals;
} catch {
  publicLoadFailed = true;
}
renderAll();
