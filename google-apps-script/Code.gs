const CALIFORNIA = "America/Los_Angeles";
const PUBLIC_SUMMARY_LIMIT = 140;
const MOOD_LIMIT = 3;
const MOOD_EMOJI = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)$/u;
const CATEGORIES = ["recreation", "academia", "health", "side_quests", "daily_life"];
const LABELS = {
  recreation: "娱乐休闲", academia: "学术与工作", health: "健康与运动",
  side_quests: "兴趣与探索", daily_life: "日常生活",
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Author").setTitle("成长进行时 · 作者区")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function exclusive_(operation) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return operation();
  } finally {
    lock.releaseLock();
  }
}

function initialize() {
  return exclusive_(() => {
    const props = PropertiesService.getScriptProperties();
    function sheet(key, title, tab) {
      const previous = props.getProperty(key);
      if (previous) return SpreadsheetApp.openById(previous);
      const created = SpreadsheetApp.create(title);
      props.setProperty(key, created.getId());
      created.setSpreadsheetTimeZone(CALIFORNIA);
      created.getSheets()[0].setName(tab);
      return created;
    }
    const privateBook = sheet("PRIVATE_ID", "成长进行时 · 私有日录", "Records");
    const publicBook = sheet("PUBLIC_ID", "成长进行时 · 公开汇总", "Summary");
    const info = { privateSheet: privateBook.getUrl(), publicSheet: publicBook.getUrl(), publicSheetId: publicBook.getId() };
    console.log(JSON.stringify(info));
    return info;
  });
}

function sheets_() {
  const props = PropertiesService.getScriptProperties();
  const privateId = props.getProperty("PRIVATE_ID");
  const publicId = props.getProperty("PUBLIC_ID");
  if (!privateId || !publicId || privateId === publicId) throw Error("请先在 Apps Script 编辑器运行 initialize。");
  return {
    privateSheet: SpreadsheetApp.openById(privateId).getSheetByName("Records"),
    publicSheet: SpreadsheetApp.openById(publicId).getSheetByName("Summary"),
  };
}

function loadBook_(sheet) {
  const count = sheet.getRange("A1").getValue();
  if (count === "") return { entries: [], revision: 0, updated: "", progress: normalizeProgress() };
  if (!Number.isSafeInteger(count) || count < 1 || count >= sheet.getMaxRows()) throw Error("私有日录的存档格式有误。");
  const body = sheet.getRange(2, 1, count, 1).getValues().map(row => {
    if (typeof row[0] !== "string" || !row[0].startsWith("J:")) throw Error("私有日录的存档格式有误。");
    return row[0].slice(2);
  }).join("");
  return JSON.parse(body);
}

function writeBook_(sheet, book) {
  const content = JSON.stringify(book);
  const chunks = [];
  for (let start = 0; start < content.length;) {
    let end = Math.min(content.length, start + 22000);
    if (/[\uD800-\uDBFF]/.test(content.charAt(end - 1)) && end < content.length) end--;
    chunks.push(["J:" + content.slice(start, end)]);
    start = end;
  }
  const previous = Number(sheet.getRange("A1").getValue()) || 0;
  const rows = [[chunks.length], ...chunks];
  while (rows.length < previous + 1) rows.push([""]);
  const extra = rows.length - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
  sheet.getRange(1, 1, rows.length, 1).setValues(rows);
  SpreadsheetApp.flush();
}

function dateString_(offset) {
  return moveDate_(Utilities.formatDate(new Date(), CALIFORNIA, "yyyy-MM-dd"), offset);
}

function moveDate_(date, offset) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function validDate_(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = new Date(value + "T00:00:00Z");
  return Number.isFinite(stamp.valueOf()) && stamp.toISOString().slice(0, 10) === value && value >= "1900-01-01" && value <= "9998-12-31";
}

function checkImport_(text) {
  if (typeof text !== "string" || text.length > 2000000) throw Error("请分批导入小于 2 MB 的 JSON。");
  const doc = JSON.parse(text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1"));
  if (doc?.version !== 1 || !Array.isArray(doc.entries) || !doc.entries.length) throw Error("请上传 version 为 1 且含有 entries 的 JSON。");
  const publicDates = new Set();
  const entries = doc.entries.map((raw, index) => {
    const kind = raw?.kind;
    const title = typeof raw?.title === "string" ? raw.title.trim() : "";
    const notes = raw?.notes ?? "";
    if (kind === "public_summary") {
      const entry = publicSummaryEntry_(raw.date, notes, raw.emojis);
      if ((!entry.notes && !entry.emojis?.length) || publicDates.has(entry.date)) throw Error("每个日期只能导入一条非空公开总结。");
      publicDates.add(entry.date);
      return entry;
    }
    if (!["activity","plan","summary","journal"].includes(kind) || !validDate_(raw.date) || !title ||
        title.length > 120 || typeof notes !== "string" || notes.length > 20000 || (kind === "summary" && !notes.trim())) {
      throw Error("第 " + (index + 1) + " 条的类型、日期、标题或正文不合要求。");
    }
    const entry = { kind, date: raw.date, title, notes };
    if (kind === "activity" || kind === "plan") {
      if (!CATEGORIES.includes(raw.category)) throw Error("第 " + (index + 1) + " 条没有有效分类。");
      entry.category = raw.category;
    }
    if (kind === "activity") {
      const minutes = raw.minutes ?? null;
      if (![0.25,0.5,1,2,3].includes(raw.effort) || (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440))) {
        throw Error("第 " + (index + 1) + " 条的经验或分钟数不合要求。");
      }
      const link = raw.planned_title ?? "";
      if (typeof link !== "string" || link.length > 120) throw Error("计划标题太长。");
      Object.assign(entry, { effort: raw.effort, minutes });
      if (link.trim()) entry.planned_title = link.trim();
    }
    return entry;
  });
  return {
    entries: [...new Map(entries.map(entry => [JSON.stringify(entry),entry])).values()],
    progress: normalizeProgress(doc.progress),
  };
}

function publicSummaryEntry_(date, text, emojis = []) {
  if (!validDate_(date)) throw Error("请选择有效的日期。");
  if (typeof text !== "string" || Array.from(text.trim()).length > PUBLIC_SUMMARY_LIMIT) {
    throw Error("公开总结最多 " + PUBLIC_SUMMARY_LIMIT + " 个字符。");
  }
  if (!Array.isArray(emojis) || emojis.length > MOOD_LIMIT ||
      emojis.some(value => typeof value !== "string" || value.length > 32 || !MOOD_EMOJI.test(value))) {
    throw Error("请选择最多三个有效的心情表情。");
  }
  const selected = [...new Set(emojis)];
  return { kind: "public_summary", date, title: "公开总结", notes: text.trim(), ...(selected.length ? { emojis: selected } : {}) };
}

function scope_(entry) {
  const group = entry.kind === "plan" ? "plan" : entry.kind === "public_summary" ? "public_summary" : "log";
  return entry.date + ":" + group;
}

function publicData_(book) {
  const { xp, points } = scoreJournal(book.entries);
  const realm = cultivationState(xp, book.progress);
  const categories = Object.fromEntries(CATEGORIES.map(key => [key, { xp: 0, minutes: 0 }]));
  const byDate = new Map();
  for (const [entry, value] of points) {
    categories[entry.category].xp += value;
    categories[entry.category].minutes += entry.minutes ?? 0;
    if (!byDate.has(entry.date)) {
      byDate.set(entry.date, Object.fromEntries(CATEGORIES.map(key => [key, 0])));
    }
    byDate.get(entry.date)[entry.category] += value;
  }
  const summaries = new Map();
  for (const entry of book.entries) {
    if (entry.kind !== "public_summary" || (!entry.notes && !entry.emojis?.length)) continue;
    const text = entry.notes ? { summary: entry.notes } : {};
    const moods = entry.emojis?.length ? { emojis: entry.emojis } : {};
    summaries.set(entry.date, { ...text, ...moods });
    if (!byDate.has(entry.date)) byDate.set(entry.date, Object.fromEntries(CATEGORIES.map(key => [key, 0])));
  }
  const daily = [...byDate].sort(([left], [right]) => right.localeCompare(left))
    .map(([date, xpByCategory]) => ({ date, xpByCategory, ...summaries.get(date) }));
  const snapshot = {
    version: 1, revision: book.revision, updatedAt: new Date().toISOString(),
    categories, dailyCount: daily.length,
    realm: { xp: realm.xp, name: realm.name, start: realm.start, target: realm.target,
      next: realm.next, symbol: realm.symbol, location: realm.location },
  };
  return { snapshot, daily };
}

function publish_(sheet, book) {
  const { snapshot, daily } = publicData_(book);
  // A1 stays compatible with the previous homepage. Each subsequent row contains only one calendar day's XP.
  const rows = [[JSON.stringify(snapshot)], ...daily.map(day => [JSON.stringify(day)])];
  const previous = sheet.getLastRow();
  while (rows.length < previous) rows.push([""]);
  const extra = rows.length - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
  sheet.getRange(1, 1, rows.length, 1).setValues(rows);
  SpreadsheetApp.flush();
  return snapshot.updatedAt;
}

function readPublicSnapshot_(sheet) {
  const raw = sheet.getRange("A1").getValue();
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function result_(sheets, book, publishNow, repairOnLoad = false) {
  const sheet = sheets.publicSheet;
  let remote = {};
  let synced = false;
  try {
    remote = readPublicSnapshot_(sheet);
    synced = remote.version === 1 && remote.revision === book.revision &&
      Number.isSafeInteger(remote.dailyCount) && remote.dailyCount >= 0 &&
      sheet.getLastRow() === remote.dailyCount + 1;
    if (publishNow || (repairOnLoad && !synced && book.revision > 0)) {
      synced = false;
      const updatedAt = publish_(sheet, book);
      remote = { updatedAt };
      synced = true;
    }
  } catch (error) {
    console.error(error.message);
  }
  const date = dateString_(0);
  const { xp, points, completed } = scoreJournal(book.entries);
  return {
    date, tomorrow: dateString_(1), synced, publicAt: remote.updatedAt || "", book,
    realm: cultivationState(xp, book.progress),
    entries: book.entries.map(entry => ({ ...entry, xp: points.get(entry) ?? null, completed: completed.has(entry) })),
  };
}

function load() {
  return exclusive_(() => {
    const sheets = sheets_();
    return result_(sheets, loadBook_(sheets.privateSheet), false, true);
  });
}

function preview(text, confirmedDate) {
  if (!validDate_(confirmedDate)) throw Error("请先确认本次记录日期。");
  const incoming = checkImport_(text);
  return exclusive_(() => {
    const sheets = sheets_();
    const book = loadBook_(sheets.privateSheet);
    const old = new Map();
    for (const entry of book.entries) {
      const key = scope_(entry);
      const items = old.get(key) ?? [];
      items.push(entry.title);
      old.set(key, items);
    }
    const scopes = [...new Set(incoming.entries.map(scope_))].filter(key => old.has(key));
    return {
      revision: book.revision, entries: incoming.entries, scopes: scopes.map(key => ({ key, old: old.get(key) })),
      hasPublicSummaries: incoming.entries.some(entry => entry.kind === "public_summary"),
      otherDates: [...new Set(incoming.entries.filter(e => e.date !==
        (e.kind === "plan" ? moveDate_(confirmedDate, 1) : confirmedDate)).map(e => e.date))].sort(),
    };
  });
}

function save(text, confirmedDate, revision, replacements, allowOtherDates, allowPublicSummaries, publicDraft) {
  if (!validDate_(confirmedDate)) throw Error("请先确认本次记录日期。");
  const incoming = checkImport_(text);
  const draft = publicDraft == null ? null : publicSummaryEntry_(confirmedDate, publicDraft.text, publicDraft.emojis);
  if (draft && !draft.notes && !draft.emojis?.length) throw Error("请填写总结或选择表情，再确认公开。");
  if (incoming.entries.some(entry => entry.kind === "public_summary") && allowPublicSummaries !== true) {
    throw Error("请确认是否公开备份中标记为公开的总结。");
  }
  if (!allowOtherDates && incoming.entries.some(e => e.date !==
      (e.kind === "plan" ? moveDate_(confirmedDate, 1) : confirmedDate))) throw Error("请确认文件中的其他日期。");
  return exclusive_(() => {
    const sheets = sheets_();
    const book = loadBook_(sheets.privateSheet);
    if (book.revision !== revision) throw Error("另一个设备更新了记录。请重新预览再确认。");
    const existing = new Set(book.entries.map(scope_));
    const accepted = incoming.entries.filter(e => !existing.has(scope_(e)) || replacements.includes(scope_(e)));
    if (!accepted.length && !draft) return result_(sheets, book, false);
    const scopes = new Set(accepted.map(scope_));
    book.entries = [...book.entries.filter(e => !scopes.has(scope_(e))), ...accepted];
    if (draft) replacePublicSummary_(book, draft);
    if (!book.progress.seed) book.progress = incoming.progress.seed ? incoming.progress : {
      ...normalizeProgress(), seed: Math.floor(Math.random() * 4294967295) + 1,
    };
    book.revision++;
    book.updated = new Date().toISOString();
    writeBook_(sheets.privateSheet, book);
    return result_(sheets, book, true);
  });
}

function replacePublicSummary_(book, entry) {
  book.entries = book.entries.filter(item => item.kind !== "public_summary" || item.date !== entry.date);
  if (entry.notes || entry.emojis?.length) book.entries.push(entry);
}

function savePublicSummary(date, text, revision, emojis) {
  const entry = publicSummaryEntry_(date, text, emojis);
  return exclusive_(() => {
    const sheets = sheets_();
    const book = loadBook_(sheets.privateSheet);
    if (book.revision !== revision) throw Error("另一台设备更新了记录。请重新加载后再发布。");
    const current = book.entries.find(item => item.kind === "public_summary" && item.date === date);
    if ((current?.notes ?? "") === entry.notes &&
        JSON.stringify(current?.emojis ?? []) === JSON.stringify(entry.emojis ?? [])) {
      return result_(sheets, book, true);
    }
    replacePublicSummary_(book, entry);
    book.revision++;
    book.updated = new Date().toISOString();
    writeBook_(sheets.privateSheet, book);
    return result_(sheets, book, true);
  });
}

function syncPublic() {
  return exclusive_(() => {
    const sheets = sheets_();
    return result_(sheets, loadBook_(sheets.privateSheet), true);
  });
}

function cultivationAction(action, revision) {
  return exclusive_(() => {
    const sheets = sheets_();
    const book = loadBook_(sheets.privateSheet);
    if (book.revision !== revision) throw Error("另一台设备更新了进度。请重新加载后再试。");
    const realm = cultivationState(scoreJournal(book.entries).xp, book.progress);
    if (action === "trial" && realm.ready) book.progress.trials++;
    else if (action === "reward" && realm.rewards.newCount) book.progress.seenRewards = realm.rewards.count;
    else return result_(sheets, book, false);
    book.revision++;
    book.updated = new Date().toISOString();
    writeBook_(sheets.privateSheet, book);
    return result_(sheets, book, true);
  });
}
