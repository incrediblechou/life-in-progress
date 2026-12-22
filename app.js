import { publicSheetId, sheetsApiKey, authorUrl } from "./config.js";

const $ = id => document.getElementById(id);
const categories = {
  recreation: ["娱乐休闲", "#bca86c"], academia: ["学术与工作", "#82ad83"],
  health: ["健康与运动", "#7faeb3"], side_quests: ["兴趣与探索", "#ab9fc0"],
  daily_life: ["日常生活", "#ca9280"],
};
const thresholds = [0, 5, 15, 35, 70];
const realms = ["炼气", "筑基", "结丹", "元婴", "化神", "炼虚", "合体", "大乘", "飞升"];
const pacific = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "short",
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

for (const name of realms) $("cultivation-path").append(element("li", name));
for (const name of ["cultivation", "progress"]) {
  $("nav-" + name).addEventListener("click", () => {
    for (const target of ["cultivation", "progress"]) {
      $(target).hidden = name !== target;
      $("nav-" + target).setAttribute("aria-pressed", String(name === target));
    }
  });
}

try {
  const url = new URL(authorUrl);
  if (url.origin === "https://script.google.com" && url.pathname.endsWith("/exec")) {
    $("author-link").href = url.href;
    $("author-link").hidden = false;
  }
} catch {
  // The public dashboard can run without an author shortcut.
}

function render(snapshot) {
  const { realm } = snapshot;
  $("realm-location").textContent = realm.location;
  $("cultivation-rank").textContent = realm.name;
  $("sigil-symbol").textContent = realm.symbol;
  $("cultivation-points").textContent = `修为 ${realm.xp} XP`;
  $("cultivation-next").textContent = realm.xp >= realm.target ? realm.next + "已至" : `距${realm.next}还需 ${realm.target - realm.xp} XP`;
  const maximum = realm.target - realm.start;
  const value = Math.min(realm.xp, realm.target) - realm.start;
  $("cultivation-progress").setAttribute("aria-valuemax", String(maximum));
  $("cultivation-progress").setAttribute("aria-valuenow", String(value));
  $("cultivation-fill").style.width = value / maximum * 100 + "%";
  for (const node of $("cultivation-path").children) {
    if (node.textContent === (realm.location === "仙界" ? "飞升" : realm.name)) node.setAttribute("aria-current", "step");
    else node.removeAttribute("aria-current");
  }
  $("public-total").textContent = `总修为 ${realm.xp} XP`;
  $("public-stats").replaceChildren(...Object.entries(categories).map(([key, [label, color]]) => {
    const { xp, minutes } = snapshot.categories[key];
    const index = thresholds.findLastIndex(limit => xp >= limit);
    const limit = thresholds[index + 1];
    const progress = element("progress");
    progress.setAttribute("aria-label", label + "等级进度");
    progress.max = limit ? limit - thresholds[index] : 1;
    progress.value = limit ? xp - thresholds[index] : 1;
    const card = element("article", undefined, "stat");
    card.style.setProperty("--accent", color);
    card.append(element("span", label, "label"), element("strong", `Lv. ${index + 1}`),
      progress, element("small", `${xp} XP${minutes ? ` · ${minutes} 分钟` : ""}`));
    return card;
  }));
  $("live-status").textContent = `更新于 ${pacific.format(new Date(snapshot.updatedAt))}（加州时间）`;
}

function validSnapshot(value) {
  return value?.version === 1 && Number.isSafeInteger(value.revision) &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    ["name", "symbol", "location", "next"].every(key => typeof value.realm?.[key] === "string") &&
    ["xp", "start", "target"].every(key => Number.isFinite(value.realm[key]) && value.realm[key] >= 0) &&
    value.realm.target > value.realm.start && value.realm.xp >= value.realm.start &&
    Object.keys(categories).every(key => ["xp", "minutes"].every(name =>
      Number.isFinite(value.categories?.[key]?.[name]) && value.categories[key][name] >= 0));
}

let latest = null;
let pending = false;
async function refresh() {
  if (!/^[\w-]+$/.test(publicSheetId) || !sheetsApiKey) {
    $("live-status").textContent = "公开页尚未连接 Google 汇总表。";
    return;
  }
  if (pending) return;
  pending = true;
  try {
    const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${publicSheetId}/values/Summary%21A1`);
    url.searchParams.set("key", sheetsApiKey);
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw Error("无法读取公开汇总");
    const { values } = await response.json();
    if (!values?.[0]?.[0]) {
      $("live-status").textContent = "暂未发布第一份汇总。";
      return;
    }
    const snapshot = JSON.parse(values[0][0]);
    if (!validSnapshot(snapshot)) throw Error("公开汇总格式不正确");
    latest = snapshot;
    render(snapshot);
  } catch {
    $("live-status").textContent = latest
      ? `暂未取到最新数据。上次成功更新：${pacific.format(new Date(latest.updatedAt))}（加州时间）`
      : "暂时无法读取公开汇总，请稍后刷新。";
  } finally {
    pending = false;
  }
}

void refresh();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void refresh();
});
setInterval(() => {
  if (!document.hidden) void refresh();
}, 60000);
