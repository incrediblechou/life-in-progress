export function localDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function planKey(date, title) {
  return date + ":" + title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function scoreJournal(entries) {
  const plans = new Map();
  const points = new Map();
  const completed = new Set();
  const matched = new Set();
  let xp = 0;

  for (const entry of entries) {
    if (entry.kind !== "plan") continue;
    const key = planKey(entry.date, entry.title);
    const group = plans.get(key) ?? [];
    group.push(entry);
    plans.set(key, group);
  }
  for (const entry of entries) {
    if (entry.kind !== "activity") continue;
    const key = planKey(entry.date, entry.planned_title || entry.title);
    const group = plans.get(key);
    const bonus = Boolean(group && !matched.has(key));
    if (bonus) {
      for (const plan of group) completed.add(plan);
      matched.add(key);
    }
    const value = entry.effort + Number(bonus);
    points.set(entry, value);
    xp += value;
  }
  return { xp, points, completed };
}
