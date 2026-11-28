(function () {
  const D = window.NIT_DATA, B = window.NITBot;
  const $ = (s) => document.querySelector(s);
  const WD = ["日", "月", "火", "水", "木", "金", "土"];
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  const state = { date: null, mem: {} }; // date=null は「今日」

  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  function diagramFor(d) {
    const row = D.calendar[ymd(d).slice(0, 7)];
    if (!row) return "tbd";
    const code = row.split(" ")[d.getDate() - 1];
    return D.calendarCodes[code] || "tbd";
  }
  function labelFor(key) {
    if (key === "none") return "運休";
    if (key === "tbd") return "未定";
    const dg = D.diagrams[key];
    return dg.note && /終バス|12\//.test(dg.note) ? `${dg.label}（${dg.note}）` : dg.label;
  }

  function ctxFor(day, now) {
    const isToday = ymd(day) === ymd(now);
    const diagram = diagramFor(day);
    return {
      now, isToday, nowMin: isToday ? now.getHours() * 60 + now.getMinutes() : -1,
      diagram, diagramLabel: labelFor(diagram),
      dateLabel: `${day.getMonth() + 1}/${day.getDate()}（${WD[day.getDay()]}）`,
      forDate: (d) => ctxFor(d, now),
    };
  }
  function ctx() {
    const now = new Date();
    return ctxFor(state.date || now, now);
  }

  // ---------- 上部パネル ----------
  function renderSeg() {
    const now = new Date(), tm = new Date(now); tm.setDate(tm.getDate() + 1);
    const cur = ymd(state.date || now);
    $("#diagramSeg").innerHTML = `
      <button role="radio" aria-checked="${cur === ymd(now)}" data-d="0">今日</button>
      <button role="radio" aria-checked="${cur === ymd(tm)}" data-d="1">明日</button>
      <label class="date-pick ${cur !== ymd(now) && cur !== ymd(tm) ? "on" : ""}">
        <svg class="ic xs"><use href="#i-calendar"/></svg>
        <input type="date" id="datePick" value="${cur}" min="${ymd(now)}" max="2027-03-31" aria-label="日付を選ぶ">
      </label>`;
  }
  $("#diagramSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-d]"); if (!b) return;
    const d = new Date(); d.setDate(d.getDate() + +b.dataset.d);
    state.date = b.dataset.d === "0" ? null : d; renderSeg(); tick();
  });
  $("#diagramSeg").addEventListener("change", (e) => {
    if (e.target.id !== "datePick" || !e.target.value) return;
    const [y, m, d] = e.target.value.split("-").map(Number);
    const pick = new Date(y, m - 1, d);
    state.date = ymd(pick) === ymd(new Date()) ? null : pick; renderSeg(); tick();
  });

  function renderNext(c) {
    const cards = [];
    for (const st of Object.keys(D.stations)) for (const dir of ["toCampus", "toStation"]) {
      const label = dir === "toCampus" ? `${D.stations[st].short} → 大学` : `大学 → ${D.stations[st].short}`;
      const ic = dir === "toCampus" ? "school" : "train";
      let body;
      const dg = D.diagrams[c.diagram];
      if (c.diagram === "none") body = `<div class="ncard-none">運休</div>`;
      else if (c.diagram === "tbd") body = `<div class="ncard-none">未定</div>`;
      else if (!dg[st]) body = `<div class="ncard-none">データ未登録</div>`;
      else {
        const all = dg[st][dir].map(B.toMin);
        if (!c.isToday) {
          body = `<div class="ncard-b"><span class="ncard-time">${B.fmt(all[0])}</span><span class="ncard-after">始発</span></div>
            <div class="ncard-after">最終 ${B.fmt(all.at(-1))}・${all.length}便</div>`;
          cards.push(`<div class="ncard"><div class="ncard-h">${B.icon(ic)}${label}</div>${body}</div>`); continue;
        }
        const list = all.filter((t) => t >= c.nowMin);
        if (!list.length) body = `<div class="ncard-none">本日終了</div>`;
        else {
          const diff = list[0] - c.nowMin;
          body = `<div class="ncard-b"><span class="ncard-time">${B.fmt(list[0])}</span>
            <span class="ncard-in ${diff <= 5 ? "soon" : ""}">${diff === 0 ? "まもなく" : `あと${diff}分`}</span></div>
            <div class="ncard-after">${list[1] != null ? `次 ${B.fmt(list[1])}` : "これが最終"}</div>`;
        }
      }
      cards.push(`<div class="ncard"><div class="ncard-h">${B.icon(ic)}${label}</div>${body}</div>`);
    }
    $("#nextCards").innerHTML = cards.join("");
  }

  function renderPeriods(c) {
    $("#periodList").innerHTML = D.periods.map((p) => {
      const on = c.isToday && c.nowMin >= B.toMin(p.start) && c.nowMin <= B.toMin(p.end);
      return `<li class="${on ? "now" : ""}"><span>${p.n}限 ${B.fmt(B.toMin(p.start))}〜${B.fmt(B.toMin(p.end))}</span>
        <button data-q="${c.isToday ? "" : c.dateLabel.replace(/（.）/, "") + " "}${p.n}限に間に合う">行きの便</button></li>`;
    }).join("");
  }
  $("#periodList").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) ask(b.dataset.q); });

  function tick() {
    const c = ctx();
    $("#clock").textContent = `${c.now.getHours()}:${String(c.now.getMinutes()).padStart(2, "0")}`;
    $("#todayLabel").textContent = (c.isToday ? "今日 " : "") + c.dateLabel;
    $("#nextTitle").textContent = c.isToday ? "次のバス" : "この日の始発・最終";
    const badge = $("#diagramBadge");
    badge.textContent = c.diagramLabel; badge.classList.toggle("off", c.diagram === "none" || c.diagram === "tbd");
    renderNext(c); renderPeriods(c);
  }

  // ---------- チャット ----------
  const log = $("#log");
  function addMsg(who, html, chips) {
    const el = document.createElement("div");
    el.className = `msg ${who}`;
    el.innerHTML = who === "bot"
      ? `<span class="avatar">${B.icon("bus")}</span><div class="bubble">${html}${chips && chips.length ? `<div class="inline-chips">${chips.map((c) => `<button class="chip" data-q="${B.esc(c.q)}">${B.icon("arrow")}${B.esc(c.label)}</button>`).join("")}</div>` : ""}</div>`
      : `<div class="bubble">${B.esc(html)}</div>`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  log.addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) ask(b.dataset.q); });

  function ask(text) {
    text = text.trim(); if (!text) return;
    addMsg("me", text);
    if (matchMedia("(max-width:820px)").matches) $("#nextWrap").open = false;
    const typing = addMsg("bot", `<span class="typing" aria-label="入力中"><span></span><span></span><span></span></span>`);
    setTimeout(() => {
      typing.remove();
      const r = B.answer(text, ctx(), state.mem);
      addMsg("bot", r.html, r.chips);
    }, 280);
  }

  $("#form").addEventListener("submit", (e) => {
    e.preventDefault(); const i = $("#q"); ask(i.value); i.value = "";
  });

  const QUICK = [
    ["clock", "次のバス", "次のバスは？"],
    ["school", "1限に間に合う", "1限に間に合うバス"],
    ["train", "帰りのバス", "大学から駅へ 次のバス"],
    ["moon", "終バス", "終バスは？"],
    ["calendar", "明日の運行", "明日は運行してる？"],
    ["bus", "時刻表", "時刻表"],
    ["ticket", "運賃・定期", "運賃"],
    ["pin", "乗り場", "乗り場はどこ？"],
    ["phone", "問い合わせ", "問い合わせ先"],
  ];
  $("#chips").innerHTML = QUICK.map(([ic, l, q]) => `<button class="chip" data-q="${q}">${B.icon(ic)}${l}</button>`).join("");
  $("#chips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) ask(b.dataset.q); });

  function greet() {
    log.innerHTML = ""; state.mem = {};
    const c = ctx();
    addMsg("bot", `<p>こんにちは。日本工業大学のスクールバスについて答えます。</p>
      <p class="muted">今日 ${c.dateLabel} は <strong>${c.diagramLabel}</strong> です。「明日」「12/24」のように日付を入れると、その日のダイヤで答えます。</p>`);
  }
  $("#clearBtn").addEventListener("click", greet);

  // ---------- テーマ ----------
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    $("#themeBtn use").setAttribute("href", t === "dark" ? "#i-sun" : "#i-moon");
  }
  applyTheme(store.get("nitbus-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  $("#themeBtn").addEventListener("click", () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(t); store.set("nitbus-theme", t);
  });

  renderSeg(); tick(); greet();
  setInterval(tick, 15000);
})();
