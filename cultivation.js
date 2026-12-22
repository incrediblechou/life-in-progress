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

export function normalizeProgress(raw) {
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

export function cultivationState(baseXp, progress) {
  const rewards = progress ? rewardProgress(baseXp, progress) : null;
  const xp = baseXp + (rewards?.earned ?? 0);
  const trials = progress?.trials ?? 0;
  if (!trials || xp < ascensionXp) {
    const index = mortalRealms.findLastIndex(([threshold]) => xp >= threshold);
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

export function createCultivation({ $, element, markSeen, passTrial }) {
  const dialog = $("reward-dialog");
  let state;
  let baseXp = 0;
  let queuedGain = 0;
  let queuedBreakthrough = "";
  let showGifts = false;
  let timer;
  let returnFocus;

  for (let index = 0; index < 12; index++) {
    const spark = element("i");
    const angle = index * Math.PI / 6;
    const distance = 89 + (index % 3) * 17;
    spark.style.setProperty("--x", Math.round(Math.cos(angle) * distance) + "px");
    spark.style.setProperty("--y", Math.round(Math.sin(angle) * distance) + "px");
    $("reward-sparks").append(spark);
  }
  for (const name of [...mortalRealms.map(([, realm]) => realm), "飞升"]) {
    $("cultivation-path").append(element("li", name));
  }

  function phase(mode) {
    dialog.dataset.phase = mode;
    $("reward-seal").hidden = mode === "history";
    $("reward-intro").hidden = mode !== "sealed";
    $("reward-reveal").hidden = mode !== "sealed";
    $("reward-detail").hidden = mode !== "reveal";
    $("reward-done").hidden = mode !== "reveal";
    $("reward-feed").hidden = mode !== "history";
  }

  function open() {
    clearTimeout(timer);
    const rewards = state?.rewards;
    if (!rewards || dialog.open || document.querySelector("dialog[open]")) return;
    returnFocus = document.activeElement;
    if (rewards.newCount) {
      phase("sealed");
      $("reward-title").textContent = "馈赠已至";
      $("reward-seal").textContent = "封";
      $("reward-intro").textContent = `${rewards.newCount} 份系统馈赠已到手。`;
      dialog.showModal();
      $("reward-reveal").focus();
      return;
    }
    phase("history");
    $("reward-title").textContent = "系统馈赠";
    const cards = rewards.recent.map(({ title, message, xp }) => {
      const header = element("div", undefined, "reward-entry-header");
      header.append(element("strong", title), element("span", `+${xp} XP`, "reward-entry-xp"));
      const card = element("li", undefined, "reward-entry");
      card.append(header, element("p", message));
      return card;
    });
    $("reward-feed").replaceChildren(...(cards.length ? cards : [
      element("li", `再积累 ${rewards.next - baseXp} XP，即可收到第一份馈赠。`, "reward-entry")
    ]));
    dialog.showModal();
    $("reward-close").focus();
  }

  function reveal() {
    const rewards = state?.rewards;
    if (!rewards?.newCount) {
      dialog.close();
      return;
    }
    const latest = rewards.recent[0];
    try {
      if (!markSeen(rewards.count)) {
        $("reward-intro").textContent = "记录已更新，请关闭后重新打开馈赠。";
        return;
      }
    } catch (error) {
      $("reward-intro").textContent = error.message;
      return;
    }
    $("reward-title").textContent = rewards.newCount === 1 ? "馈赠揭晓" : `${rewards.newCount} 份馈赠揭晓`;
    $("reward-seal").textContent = latest.title.at(-1);
    $("reward-name").textContent = latest.title;
    $("reward-bonus").textContent = `+${rewards.newXp} XP`;
    $("reward-message").textContent = latest.message;
    $("reward-more").hidden = rewards.newCount === 1;
    $("reward-more").textContent = `含另外 ${rewards.newCount - 1} 份馈赠的经验`;
    phase("reveal");
    $("reward-done").focus();
  }

  function flyExperience(amount, source) {
    const stage = $("game-stage").getBoundingClientRect();
    const button = source.getBoundingClientRect();
    const meter = $("cultivation-progress").getBoundingClientRect();
    const x = button.left + button.width / 2;
    const y = button.top + 6;
    const gain = element("span", `+${amount} XP`, "floating-xp");
    gain.style.left = x - stage.left + "px";
    gain.style.top = y - stage.top + "px";
    gain.style.setProperty("--travel-x", meter.left + meter.width * .55 - x + "px");
    gain.style.setProperty("--travel-y", meter.top + meter.height / 2 - y + "px");
    $("game-feedback").append(gain);
    setTimeout(() => gain.remove(), 900);
  }

  function pulseSigil() {
    const sigil = $("cultivation-sigil");
    sigil.classList.remove("is-pulsing");
    void sigil.offsetWidth;
    sigil.classList.add("is-pulsing");
  }

  function showBreakthrough(name) {
    const feedback = $("game-feedback");
    feedback.querySelector(".breakthrough")?.remove();
    const notice = element("span", `突破 · ${name}`, "breakthrough");
    feedback.append(notice);
    setTimeout(() => notice.remove(), 1620);
  }

  function present() {
    if ($("cultivation").hidden || document.querySelector("dialog[open]")) return;
    if (queuedGain) {
      pulseSigil();
      flyExperience(queuedGain, $("cultivation-add"));
    }
    if (queuedBreakthrough) {
      pulseSigil();
      showBreakthrough(queuedBreakthrough);
    }
    queuedGain = 0;
    queuedBreakthrough = "";
    if (showGifts && state?.rewards?.newCount) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!$("cultivation").hidden && showGifts && state?.rewards?.newCount && !document.querySelector("dialog[open]")) {
          showGifts = false;
          open();
        }
      }, 620);
    }
  }

  function update(nextBase, nextProgress, animate = false) {
    const previous = state;
    baseXp = nextBase;
    state = cultivationState(baseXp, nextProgress);
    if (!state.rewards) {
      clearTimeout(timer);
      queuedGain = 0;
      queuedBreakthrough = "";
      showGifts = false;
      if (dialog.open) dialog.close();
      $("reward-feed").replaceChildren();
      for (const id of ["reward-name", "reward-message", "reward-more", "reward-bonus", "reward-intro"]) {
        $(id).textContent = "";
      }
    } else if (previous && animate) {
      queuedGain += Math.max(0, state.xp - previous.xp);
      if (previous.name !== state.name) queuedBreakthrough = state.name;
      if (state.rewards.count > (previous.rewards?.count ?? 0) && state.rewards.newCount) showGifts = true;
    }

    const { xp, rewards, start, name, target, next, ready } = state;
    $("realm-location").textContent = state.location;
    $("cultivation-rank").textContent = name;
    $("sigil-symbol").textContent = state.symbol;
    $("cultivation-points").textContent = `${rewards ? "修为" : "公开修为"} ${xp} XP`;
    $("cultivation-next").textContent = xp >= target ? next + "已至" : `距${next}还需 ${target - xp} XP`;
    const meter = $("cultivation-progress");
    const progress = Math.min(xp, target) - start;
    meter.setAttribute("aria-valuemax", String(target - start));
    meter.setAttribute("aria-valuenow", String(progress));
    meter.setAttribute("aria-valuetext", $("cultivation-next").textContent);
    $("cultivation-fill").style.width = 100 * progress / (target - start) + "%";
    $("cultivation-trial").hidden = !ready;
    $("cultivation-trial").textContent = state.trials ? "渡过仙劫" : "渡劫飞升";
    $("reward-open").hidden = !rewards;
    $("reward-open").classList.toggle("has-gift", Boolean(rewards?.newCount));
    $("reward-next").textContent = !rewards ? "" : rewards.newCount
      ? `${rewards.newCount} 份待揭晓`
      : `距下份 ${rewards.next - baseXp} XP`;
    for (const node of $("cultivation-path").children) {
      if (node.textContent === name || (node.textContent === "飞升" && state.location === "仙界")) {
        node.setAttribute("aria-current", "step");
      } else {
        node.removeAttribute("aria-current");
      }
    }
    present();
  }

  $("reward-open").addEventListener("click", open);
  $("reward-reveal").addEventListener("click", reveal);
  $("reward-close").addEventListener("click", () => dialog.close());
  $("reward-done").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    if (returnFocus?.isConnected && !returnFocus.disabled && !returnFocus.hidden) returnFocus.focus();
    else $("cultivation-add").focus();
  });
  $("cultivation-trial").addEventListener("click", () => {
    if (!state?.ready) return;
    try {
      passTrial(state.trials);
      if ($("cultivation-trial").hidden) $("cultivation-add").focus();
    } catch (error) {
      $("cultivation-next").textContent = error.message;
    }
  });
  return { update, present };
}
