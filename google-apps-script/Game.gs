const mortalRealms = [
  [0, "炼气"], [5, "筑基"], [15, "结丹"], [35, "元婴"], [70, "化神"],
  [120, "炼虚"], [190, "合体"], [280, "大乘"]
];
const ascensionXp = 400;
const immortalStep = 120;

const rewardNotes = [
  ["初见灵光", "那些看起来很小的开始，也值得记下来。", 1],
  ["回气丹", "停过一阵还能回来，这一步就已经很有分量。", 2],
  ["藏光符", "有些进展当下看不出来。过段时间回头，就看得见了。", 2],
  ["养神茶", "今天做到这里就很好。也给自己留一点喘气的时间。", 1],
  ["聚灵石", "你给在乎的事留出了一点位置。这份心意值得被记住。", 3],
  ["行路笺", "等你下次觉得自己没进展，可以回来看看今天。", 1],
  ["一盏灯", "有一点进展就能把路照亮一些。", 2],
  ["归来印", "哪天想再继续，就从那天能做的一小步开始。", 3],
];
const realmSymbols = ["气", "基", "丹", "婴", "神", "虚", "合", "乘"];

function normalizeProgress(raw) {
  const integer = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return {
    seed: integer(raw?.seed) >>> 0,
    seenRewards: integer(raw?.seenRewards),
    trials: integer(raw?.trials),
  };
}

function rewardProgress(baseXp, progress) {
  let next = 5;
  const recent = [];
  let count = 0;
  let earned = 0;
  let newCount = 0;
  let newXp = 0;
  let pool = [];
  let previous;
  let randomState = progress.seed;
  // Replay a profile's reward draws whenever records change. Scores can be rebuilt from the same inputs.
  const pick = (length) => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return Math.floor(randomState / 4294967296 * length);
  };
  while (next <= baseXp) {
    if (!pool.length) pool = [...rewardNotes];
    const options = pool.length > 1 ? pool.filter((reward) => reward !== previous) : pool;
    const reward = options[pick(options.length)];
    pool.splice(pool.indexOf(reward), 1);
    previous = reward;
    const [title, message, xp] = reward;
    recent.unshift({ title, message, xp });
    if (recent.length > 3) recent.pop();
    count++;
    earned += xp;
    if (count > progress.seenRewards) {
      newXp += xp;
      newCount++;
    }
    next += 6 + pick(5);
  }
  return { next, recent, count, earned, newCount, newXp };
}

function cultivationState(baseXp, progress) {
  const rewards = progress ? rewardProgress(baseXp, progress) : null;
  const xp = baseXp + (rewards?.earned ?? 0);
  const trials = progress?.trials ?? 0;
  if (!trials || xp < ascensionXp) {
    let index = mortalRealms.length - 1;
    while (xp < mortalRealms[index][0]) index--;
    const [start, name] = mortalRealms[index];
    const [target, next] = mortalRealms[index + 1] ?? [ascensionXp, "飞升天劫"];
    return {
      xp, rewards, trials, start, name, target, next, symbol: realmSymbols[index],
      location: start >= 120 ? "灵界" : "人界", ready: Boolean(progress && xp >= ascensionXp),
    };
  }
  const earnedTier = 1 + Math.floor((xp - ascensionXp) / immortalStep);
  const tier = Math.min(earnedTier, trials * 3);
  const target = ascensionXp + tier * immortalStep;
  const trial = tier % 3 === 0;
  return {
    xp, rewards, trials, start: target - immortalStep, name: "仙阶 " + tier, target, next: trial ? "仙劫" : "仙阶 " + (tier + 1),
    symbol: "仙", location: "仙界", ready: trial && xp >= target,
  };
}

function planKey(date, title) {
  return date + ":" + title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function scoreJournal(entries, published = false) {
  const plans = new Map();
  const points = new Map();
  const completed = new Set();
  const matched = new Set();
  let xp = 0;

  if (published) {
    for (const entry of entries) {
      if (entry.kind === "plan" && entry.completed) completed.add(entry);
      if (entry.kind !== "activity") continue;
      const value = entry.effort + (entry.plan_bonus ?? 0);
      points.set(entry, value);
      xp += value;
    }
    return { xp, points, completed };
  }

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
