(function () {
  const D = window.NIT_DATA, B = window.NITBot;
  const $ = (s) => document.querySelector(s);
  const WD = ["日", "月", "火", "水", "木", "金", "土"];
  const state = { date: null, mem: {}, calMonth: null }; // date=null は「今日」

  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const ym = (d) => ymd(d).slice(0, 7);
  const months = Object.keys(D.calendar).sort();

  function diagramFor(d) {
    const row = D.calendar[ym(d)];
    if (!row) return "tbd";
    return D.calendarCodes[row.split(" ")[d.getDate() - 1]] || "tbd";
  }
  function labelFor(key) {
    if (key === "none") return "運休";
    if (key === "tbd") return "未定";
    const dg = D.diagrams[key];
    return dg.note && /終バス|12\//.test(dg.note) ? `${dg.label}（${dg.note}）` : dg.label;
  }
  // 公式カレンダーと同じ色分け
  const dgClass = (key) =>
    key === "weekday" ? "dg-weekday" : /^sat/.test(key) ? "dg-sat" : key === "none" ? "dg-none" : key === "tbd" ? "dg-tbd" : "dg-special";

  function ctxFor(day, now) {
    const isToday = ymd(day) === ymd(now);
    const diagram = diagramFor(day);
    return {
      now, isToday, nowMin: isToday ? now.getHours() * 60 + now.getMinutes() : -1,
      diagram, diagramLabel: labelFor(diagram), diagramClass: dgClass(diagram),
      dateLabel: `${day.getMonth() + 1}/${day.getDate()}（${WD[day.getDay()]}）`,
      forDate: (d) => ctxFor(d, now),
    };
  }
  const ctx = () => { const now = new Date(); return ctxFor(state.date || now, now); };

  function setDate(d) {
    const now = new Date();
    state.date = !d || ymd(d) === ymd(now) ? null : d;
    state.calMonth = ym(state.date || now);
    renderSeg(); tick();
  }

  // ---------- 日付切り替え ----------
  // 3つ目の欄は、実際に日付を選んでいるときだけ日付を出す（それ以外は「日付を選ぶ」）
  // 欄そのものは最初に1回だけ作り、あとは中身だけ書き換える（作り直すとiPhoneの日付選択が閉じてしまう）
  function renderSeg() {
    const seg = $("#diagramSeg");
    const now = new Date(), tm = new Date(now); tm.setDate(tm.getDate() + 1);
    const cur = state.date || now;
    const isToday = ymd(cur) === ymd(now), isTm = ymd(cur) === ymd(tm), custom = !isToday && !isTm;
    if (!seg.firstElementChild) {
      seg.innerHTML = `
        <button role="radio" data-d="0">今日</button>
        <button role="radio" data-d="1">明日</button>
        <label class="date-pick"><svg class="ic xs"><use href="#i-calendar"/></svg><span></span>
          <input type="date" id="datePick" aria-label="日付を選ぶ"></label>`;
    }
    const [b0, b1] = seg.querySelectorAll("button");
    b0.setAttribute("aria-checked", isToday); b1.setAttribute("aria-checked", isTm);
    const lab = seg.querySelector(".date-pick"), inp = $("#datePick");
    lab.classList.toggle("on", custom);
    lab.querySelector("span").textContent = custom ? `${cur.getMonth() + 1}/${cur.getDate()}(${WD[cur.getDay()]})` : "日付を選ぶ";
    const last = months.length ? (() => { const [y, m] = months.at(-1).split("-").map(Number); return ymd(new Date(y, m, 0)); })() : "";
    inp.min = ymd(now); if (last) inp.max = last;
    if (document.activeElement !== inp) inp.value = custom ? ymd(cur) : "";
  }
  $("#diagramSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-d]"); if (!b) return;
    const d = new Date(); d.setDate(d.getDate() + +b.dataset.d); setDate(d);
  });
  $("#diagramSeg").addEventListener("change", onPick);
  function onPick(e) {
    if (e.target.id !== "datePick" || !e.target.value) return;
    const [y, m, d] = e.target.value.split("-").map(Number);
    const pick = new Date(y, m - 1, d);
    if (ymd(pick) === ymd(state.date || new Date())) return; // 今選んでいる日と同じなら何もしない
    setDate(pick);
  }

  // ---------- 次のバス（駅ごと） ----------
  // どの状態でも「大きい行＋小さい行」の2段で高さを揃える
  const cell = (main, sub = "", mainCls = "", subHtml = false) =>
    `<div class="ncard-main ${mainCls}">${main}</div><div class="ncard-sub">${sub || "&nbsp;"}</div>`;

  function renderNext(c) {
    const out = [];
    for (const st of Object.keys(D.stations)) {
      const S = D.stations[st], rows = [];
      for (const dir of ["toCampus", "toStation"]) {
        const head = dir === "toCampus" ? `${B.icon("school")}大学行き` : `${B.icon("train")}駅行き`;
        const dg = D.diagrams[c.diagram];
        let body;
        if (c.diagram === "none") body = cell("運休", "", "is-text");
        else if (c.diagram === "tbd") body = cell("未定", "公式カレンダーで確認", "is-text");
        else if (!dg[st]) body = cell("—", "公式サイトで確認", "is-text");
        else {
          const all = dg[st][dir].map(B.toMin);
          if (!c.isToday) {
            body = cell(tm(all[0]), `最終 <span class="num">${B.fmt(all.at(-1))}</span>・${all.length}便`, "num");
          } else {
            const list = all.filter((t) => t >= c.nowMin);
            if (!list.length) body = cell("本日終了", `最終 <span class="num">${B.fmt(all.at(-1))}</span>`, "is-text");
            else {
              const diff = list[0] - c.nowMin;
              // 大きい時刻の右に「あと◯分」、下の行は2本目（その次）の便
              const left = `<span class="ncard-left ${diff <= 5 ? "soon" : ""}">${diff === 0 ? "すぐ" : `あと${diff}分`}</span>`;
              body = cell(`${tm(list[0])}${left}`, list[1] != null ? `その次 <span class="num">${B.fmt(list[1])}</span>` : "この便が最終", "num");
            }
          }
        }
        rows.push(`<div class="ncard"><div class="ncard-h">${head}</div>${body}</div>`);
      }
      out.push(`<div class="st-group ${st === "tobu" ? "st-tobu" : "st-jr"}">
        <div class="st-name">${B.icon("train", "xs")}${S.name}<small>${S.exit}・約${S.minutes}分</small></div>
        <div class="st-rows">${rows.join("")}</div></div>`);
    }
    $("#nextCards").innerHTML = out.join("");
  }

  // ---------- チャット上の1行サマリー（スマホ） ----------
  // サマリーの1マス：[時刻][あと◯分] を固定幅で並べ、上下の行で位置が揃うようにする
  const tm = (m) => B.fmt(m).replace(":", '<span class="colon">:</span>');

  function stripVal(c, st, dir) {
    const dg = D.diagrams[c.diagram];
    const txt = (t) => `<span class="st-text">${t}</span>`;
    if (c.diagram === "none") return txt("運休");
    if (c.diagram === "tbd") return txt("未定");
    if (!dg[st]) return txt("—");
    const all = dg[st][dir].map(B.toMin);
    if (!c.isToday) return `<b class="num">${tm(all[0])}</b><em class="first">始発</em>`;
    const n = all.find((t) => t >= c.nowMin);
    if (n == null) return txt("本日終了");
    const d = n - c.nowMin;
    return `<b class="num">${tm(n)}</b><em class="${d <= 5 ? "soon" : ""}">${d ? `${d}分` : "すぐ"}</em>`;
  }
  function renderStrip(c) {
    // 「大学行き／駅行き」は見出し行にまとめ、各行には駅名と時刻だけを並べる（駅名の幅を確保するため）
    const head = `<span class="sh">駅</span><span class="sh">大学行き</span><span class="sh">駅行き</span>`;
    const row = (st, cls, name) => `<span class="sn ${cls}"><span class="sn-t">${name}</span></span>
      <span class="sv">${stripVal(c, st, "toCampus")}</span>
      <span class="sv">${stripVal(c, st, "toStation")}</span>`;
    $("#strip").innerHTML = head + `<span class="go"><svg class="ic"><use href="#i-chevron"/></svg></span>` + row("tobu", "tobu", "東武動物公園駅") + row("shinshiraoka", "jr", "新白岡駅");
  }

  // ---------- 表示切り替え（スマホ） ----------
  function setView(v) {
    document.body.dataset.view = v;
    document.querySelectorAll(".tabbar button").forEach((b) => {
      if (b.dataset.view === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    const l = document.getElementById("log");
    if (v === "chat") requestAnimationFrame(() => (l.scrollTop = l.scrollHeight));
    else { document.querySelector(".panel").scrollTop = 0; requestAnimationFrame(() => scrollTTToNow()); }
  }
  document.querySelector(".tabbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-view]"); if (b) setView(b.dataset.view); });
  $("#strip").addEventListener("click", () => setView("info"));

  // ---------- 時刻表（駅タブ切り替え） ----------
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  state.ttStation = store.get("nitbus-tt") === "shinshiraoka" ? "shinshiraoka" : "tobu";
  let ttKey = "";
  function renderTT(c, force) {
    const key = `${c.dateLabel}|${c.diagram}|${state.ttStation}|${c.nowMin}`;
    if (!force && key === ttKey) return;
    const firstOfView = !ttKey.startsWith(`${c.dateLabel}|${c.diagram}|${state.ttStation}|`);
    ttKey = key;
    document.querySelectorAll("#ttTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.st === state.ttStation));
    $("#ttDay").textContent = `${c.isToday ? "今日 " : ""}${c.dateLabel}`;
    const wrap = $("#ttWrap");
    let html;
    if (c.diagram === "none") html = `<p class="tt-msg">この日は運休です</p>`;
    else if (c.diagram === "tbd") html = `<p class="tt-msg">この日の運行は未定です</p>`;
    else html = B.ttTable(c, state.ttStation, ["toCampus", "toStation"]) || `<p class="tt-msg">時刻は公式サイトで確認してください</p>`;
    const keep = wrap.scrollTop;
    wrap.innerHTML = html;
    // 今日なら今の時刻の行が見えるように（表の中だけをスクロール）
    if (firstOfView) scrollTTToNow(c); else wrap.scrollTop = keep;
  }
  function scrollTTToNow(c = ctx()) {
    const wrap = $("#ttWrap");
    const cur = c.isToday ? [...wrap.querySelectorAll("tr[data-h]")].find((r) => +r.dataset.h >= Math.floor(c.nowMin / 60)) : null;
    const head = wrap.querySelector(".tt-head");
    wrap.scrollTop = cur ? cur.offsetTop - (head ? head.offsetHeight : 0) : 0;
  }
  $("#ttTabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-st]"); if (!b) return;
    state.ttStation = b.dataset.st; store.set("nitbus-tt", state.ttStation); renderTT(ctx(), true);
  });

  // ---------- 運行カレンダー ----------
  function renderCal(c) {
    const now = new Date();
    if (!state.calMonth) state.calMonth = ym(now);
    const [y, m] = state.calMonth.split("-").map(Number);
    $("#calTitle").textContent = `${y}年${m}月`;
    const i = months.indexOf(state.calMonth);
    $("#calPrev").disabled = i <= 0 || state.calMonth <= ym(now);
    $("#calNext").disabled = i < 0 || i >= months.length - 1;
    const first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate();
    const sel = ymd(state.date || now), today = ymd(now);
    let h = `<thead><tr>${WD.map((w) => `<th>${w}</th>`).join("")}</tr></thead><tbody><tr>`;
    for (let k = 0; k < first.getDay(); k++) h += "<td></td>";
    for (let d = 1; d <= days; d++) {
      const dt = new Date(y, m - 1, d), key = diagramFor(dt), id = ymd(dt);
      const cls = [dgClass(key), id === today ? "today" : "", id === sel ? "sel" : ""].join(" ");
      h += `<td><button class="${cls}" data-date="${id}" ${id < today ? "disabled" : ""} title="${m}/${d} ${labelFor(key)}" aria-label="${m}月${d}日 ${labelFor(key)}">${d}</button></td>`;
      if (dt.getDay() === 6 && d < days) h += "</tr><tr>";
    }
    $("#cal").innerHTML = h + "</tr></tbody>";
  }
  $("#cal").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-date]"); if (!b || b.disabled) return;
    const [y, m, d] = b.dataset.date.split("-").map(Number); setDate(new Date(y, m - 1, d));
  });
  const moveMonth = (n) => {
    const i = months.indexOf(state.calMonth) + n;
    if (months[i]) { state.calMonth = months[i]; renderCal(ctx()); }
  };
  $("#calPrev").addEventListener("click", () => moveMonth(-1));
  $("#calNext").addEventListener("click", () => moveMonth(1));

  // ---------- 授業時間 ----------
  function renderPeriods(c) {
    const pre = c.isToday ? "" : c.dateLabel.replace(/（.）/, "") + " ";
    $("#periodList").innerHTML = D.periods.map((p) => {
      const on = c.isToday && c.nowMin >= B.toMin(p.start) && c.nowMin <= B.toMin(p.end);
      return `<li class="${on ? "now" : ""}"><span><b>${p.n}限</b>${B.fmt(B.toMin(p.start))}〜${B.fmt(B.toMin(p.end))}</span>
        <button data-q="${pre}${p.n}限に間に合う">行きの便</button></li>`;
    }).join("");
  }
  $("#periodList").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) ask(b.dataset.q); });

  function tick() {
    const c = ctx();
    $("#clock").textContent = `${c.now.getHours()}:${String(c.now.getMinutes()).padStart(2, "0")}`;
    $("#todayLabel").textContent = (c.isToday ? "今日 " : "") + c.dateLabel;
    const badge = $("#diagramBadge");
    badge.textContent = c.diagramLabel; badge.className = `diagram ${c.diagramClass}`;
    $("#nextTitleSp").textContent =
      c.diagram === "none" ? "この日は運休" : c.diagram === "tbd" ? "この日の運行は未定" : c.isToday ? "次のバス" : "この日の始発・最終";
    renderNext(c); renderCal(c); renderPeriods(c); renderStrip(c); renderTT(c);
  }

  // ---------- チャット ----------
  const log = $("#log");
  // 画面の高さが変わっても（次のバスの開閉・アドレスバー）最新のメッセージを見えるままにする
  let stick = true;
  log.addEventListener("scroll", () => { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40; });
  if (window.ResizeObserver) new ResizeObserver(() => { if (stick) log.scrollTop = log.scrollHeight; }).observe(log);
  function addMsg(who, html, chips) {
    const el = document.createElement("div");
    el.className = `msg ${who}`;
    el.innerHTML = who === "bot"
      ? `<span class="avatar">${B.icon("bus")}</span><div class="bubble">${html}${chips && chips.length ? `<div class="inline-chips">${chips.map((c) => `<button class="chip" data-q="${B.esc(c.q)}">${B.icon("arrow")}${B.esc(c.label)}</button>`).join("")}</div>` : ""}</div>`
      : `<div class="bubble">${B.esc(html)}</div>`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight; stick = true;
    return el;
  }
  log.addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) ask(b.dataset.q); });

  function ask(text) {
    text = text.trim(); if (!text) return;
    addMsg("me", text);
    setView("chat");
    const typing = addMsg("bot", `<span class="typing" aria-label="入力中"><span></span><span></span><span></span></span>`);
    setTimeout(() => {
      typing.remove();
      const now = new Date();
      const r = B.answer(text, ctxFor(now, now), state.mem);
      addMsg("bot", r.html, r.chips);
    }, 250);
  }
  // キーボードが本当に出ている間だけ下タブを隠す。
  // iPhoneはキーボードを閉じても入力欄のフォーカスが残ることがあるので、
  // 「フォーカス」ではなく「見えている画面の高さが大きく縮んだか」で判定する。
  const vv = window.visualViewport;
  let fullH = vv ? vv.height : innerHeight;
  function updateKb() {
    const h = vv ? vv.height : innerHeight;
    if (h > fullH) fullH = h;
    const kb = document.activeElement === $("#q") && h < fullH * 0.78;
    document.body.classList.toggle("kb-open", kb);
  }
  if (vv) vv.addEventListener("resize", updateKb);
  addEventListener("orientationchange", () => { setTimeout(() => { fullH = vv ? vv.height : innerHeight; updateKb(); }, 400); });
  $("#q").addEventListener("focus", () => setTimeout(updateKb, 350));
  $("#q").addEventListener("blur", () => document.body.classList.remove("kb-open"));
  $("#form").addEventListener("submit", (e) => { e.preventDefault(); const i = $("#q"); ask(i.value); i.value = ""; });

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
    addMsg("bot", `<p>日本工業大学スクールバスの時刻・運行日・運賃について答えます。</p>
      <p class="muted">今日${c.dateLabel}は<strong>${c.diagramLabel}</strong>です。「明日」「12/24」のように日付を入れると、その日のダイヤで答えます。</p>`);
  }
  $("#clearBtn").addEventListener("click", greet);

  document.body.dataset.view = "chat";
  document.querySelectorAll(".fsb").forEach((el) => {
    let t; el.addEventListener("scroll", () => { el.classList.add("is-scrolling"); clearTimeout(t); t = setTimeout(() => el.classList.remove("is-scrolling"), 900); }, { passive: true });
  });
  renderSeg(); tick(); greet();
  setInterval(tick, 15000);
})();
