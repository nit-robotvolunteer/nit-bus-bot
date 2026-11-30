// NITバス ルールベース応答エンジン（外部API不要）
(function () {
  const D = window.NIT_DATA;
  const ST = Object.keys(D.stations); // ["tobu","shinshiraoka"]

  const icon = (id, cls = "") => `<svg class="ic ${cls}"><use href="#i-${id}"/></svg>`;
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const fmt = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  const pad = (t) => fmt(toMin(t));
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // 全角→半角、漢数字（1〜5）→数字
  function normalize(s) {
    return s
      .replace(/[０-９：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[一二三四五](?=\s*(限|時限|コマ))/g, (c) => "一二三四五".indexOf(c) + 1)
      .toLowerCase();
  }

  function detectStations(q) {
    const r = [];
    if (/東武|動物|とうぶ|tobu|伊勢崎|スカイツリー|日比谷|半蔵門/.test(q)) r.push("tobu");
    if (/白岡|しらおか|jr|宇都宮|湘南/.test(q)) r.push("shinshiraoka");
    return r;
  }

  function detectDir(q) {
    const toSt = /帰|大学発|学校発|キャンパス発|大学から|学校から|駅へ|駅まで|駅行|下校|戻/.test(q);
    const toCp = /大学へ|大学まで|大学行|学校へ|学校まで|登校|駅発|駅から|行き方|向かう|キャンパスへ/.test(q);
    if (toSt && !toCp) return "toStation";
    if (toCp && !toSt) return "toCampus";
    if (toSt && toCp) return /駅から|駅発/.test(q) ? "toCampus" : "toStation";
    return null;
  }

  // 「明日」「12/24」「1月9日」「来週月曜」などから日付を取り出す
  function detectDate(q, base) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    if (/明後日|あさって/.test(q)) { d.setDate(d.getDate() + 2); return d; }
    if (/明日|あした|あす/.test(q)) { d.setDate(d.getDate() + 1); return d; }
    if (/今日|きょう|本日/.test(q)) return d;
    let m = q.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/);
    if (m) {
      const mo = +m[1] - 1, da = +m[2];
      if (mo > 11 || da < 1 || da > 31) return null;
      let y = d.getFullYear();
      if (mo < d.getMonth() - 1) y++; // 年度をまたぐ（11月に「1/9」→翌年）
      return new Date(y, mo, da);
    }
    m = q.match(/(来週|次の|今週)?\s*([日月火水木金土])曜/);
    if (m) {
      const w = "日月火水木金土".indexOf(m[2]);
      let diff;
      if (m[1] === "来週") { // 月曜始まりで翌週
        const toMon = (8 - d.getDay()) % 7 || 7;
        diff = toMon + (w + 6) % 7;
      } else diff = (w - d.getDay() + 7) % 7;
      d.setDate(d.getDate() + diff); return d;
    }
    return null;
  }

  function detectTime(q) {
    q = q.replace(/\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?/g, "");
    const m = q.match(/(\d{1,2})\s*[:時]\s*(\d{1,2})?\s*分?/);
    if (!m) return null;
    let h = +m[1], mi = m[2] ? +m[2] : 0;
    if (/半/.test(q.slice(m.index, m.index + m[0].length + 1)) && !m[2]) mi = 30;
    if (/午後|夕方|夜/.test(q) && h < 12) h += 12;
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }

  function sched(ctx, st, dir) {
    if (ctx.diagram === "none") return { none: true };
    if (ctx.diagram === "tbd") return { tbd: true };
    const dg = D.diagrams[ctx.diagram];
    if (!dg || !dg[st]) return { missing: true, label: dg ? dg.label : "" };
    return { list: dg[st][dir].map(toMin), label: dg.label };
  }

  const dirLabel = (st, dir) =>
    dir === "toCampus" ? `${D.stations[st].short} → 大学` : `大学 → ${D.stations[st].short}`;
  const sec = (st, dir, extra = "") =>
    `<p class="sec ${st === "tobu" ? "tobu" : "jr"}">${icon(dirIcon(dir), "xs")}${dirLabel(st, dir)}${extra}</p>`;
  const dirIcon = (dir) => (dir === "toCampus" ? "school" : "train");

  let ctxDate = "";
  function unavailable(s) {
    if (s.none) return `<p class="ih">${icon("alert", "xs")}<span>${ctxDate}は<strong>運休</strong>です。</span></p>`;
    if (s.tbd) return `<p class="ih">${icon("alert", "xs")}<span>${ctxDate}の運行は<strong>未定</strong>です。</span></p><p><a href="${D.sources.schedule}" target="_blank" rel="noopener">公式の運行カレンダー ${icon("external", "xs")}</a> で最新情報を確認してください。</p>`;
    return `<p>この日は<strong>${s.label}</strong>です。時刻はこのサイトに登録されていません。</p>
      <p><a href="${D.sources.schedule}" target="_blank" rel="noopener">公式の運行カレンダー・時刻表 ${icon("external", "xs")}</a> で確認してください。</p>`;
  }

  // ---------- 各インテント ----------
  function nextBuses(ctx, sts, dirs, from, count = 3) {
    let html = "";
    const isNow = from === ctx.nowMin;
    html += `<p>${isNow ? "今から" : from === 0 ? "この日の始発から" : fmt(from) + " 以降"}のバスです。</p>`;
    for (const st of sts) for (const dir of dirs) {
      const s = sched(ctx, st, dir);
      html += sec(st, dir);
      if (!s.list) { html += unavailable(s); continue; }
      const up = s.list.filter((t) => t >= from).slice(0, count);
      if (!up.length) { html += `<p class="muted">本日のこの方向のバスは終了しました（終バス ${fmt(s.list.at(-1))}）。</p>`; continue; }
      html += `<div class="times">${up.map((t, i) => `<span class="${i === 0 ? "hl" : ""}">${fmt(t)}</span>`).join("")}</div>`;
      if (isNow) html += `<p class="muted">${up[0] - from ? `あと ${up[0] - from} 分` : "すぐ"}・所要 約${D.stations[st].minutes}分</p>`;
    }
    return html;
  }

  function periodArrive(ctx, p, sts) {
    const deadline = toMin(p.start) - D.walkMargin;
    let html = `<p><strong>${p.n}限（${pad(p.start)}開始）</strong>に間に合うバス</p><p class="muted">到着後${D.walkMargin}分の移動を見込んで ${fmt(deadline)} までに大学着の便</p>`;
    const started = ctx.isToday && ctx.nowMin >= toMin(p.start);
    if (started) html += `<p class="note">${icon("alert")}今日の${p.n}限はすでに始まっています。下は時刻表上の便です。</p>`;
    for (const st of sts) {
      const s = sched(ctx, st, "toCampus");
      const m = D.stations[st].minutes;
      html += sec(st, "toCampus", `（約${m}分）`);
      if (!s.list) { html += unavailable(s); continue; }
      const ok = s.list.filter((t) => t + m <= deadline);
      if (!ok.length) { html += `<p class="muted">間に合う便がありません（始発 ${fmt(s.list[0])}）。</p>`; continue; }
      const last = ok.at(-1), prev = ok.at(-2);
      html += `<p>ギリギリ <span class="big">${fmt(last)}</span> 発 → ${fmt(last + m)}頃着</p>`;
      if (prev != null) html += `<p class="muted">余裕を持つなら ${fmt(prev)} 発（${fmt(prev + m)}頃着）</p>`;
      if (ctx.isToday && !started && last < ctx.nowMin) html += `<p class="note">${icon("alert")}この便はすでに出発したため、今からでは間に合いません。</p>`;
    }
    return html;
  }

  function periodAfter(ctx, p, sts) {
    const from = toMin(p.end) + D.walkMargin;
    let html = `<p><strong>${p.n}限終了（${pad(p.end)}）</strong>後に乗れるバス</p><p class="muted">乗り場まで${D.walkMargin}分として ${fmt(from)} 以降の便</p>`;
    for (const st of sts) {
      const s = sched(ctx, st, "toStation");
      html += sec(st, "toStation");
      if (!s.list) { html += unavailable(s); continue; }
      const up = s.list.filter((t) => t >= from).slice(0, 3);
      html += up.length
        ? `<div class="times">${up.map((t, i) => `<span class="${i ? "" : "hl"}">${fmt(t)}</span>`).join("")}</div><p class="muted">待ち時間 約${up[0] - toMin(p.end)}分</p>`
        : `<p class="muted">この後の便はありません。</p>`;
    }
    return html;
  }

  function firstLast(ctx, sts, dirs, last) {
    let html = `<p>${last ? "終バス" : "始発"}の時刻です。</p><table><tr><th>区間</th><th>${last ? "終バス" : "始発"}</th></tr>`;
    let miss = null;
    for (const st of sts) for (const dir of dirs) {
      const s = sched(ctx, st, dir);
      if (!s.list) { miss = s; continue; }
      html += `<tr><td>${dirLabel(st, dir)}</td><td><strong>${fmt(last ? s.list.at(-1) : s.list[0])}</strong></td></tr>`;
    }
    html += "</table>";
    if (miss) html = unavailable(miss);
    return html;
  }

  // 公式サイトと同じ「時 × 分」形式の時刻表（大学行き・駅行きを横に並べる）
  function ttTable(ctx, st, dirs) {
    const lists = dirs.map((dir) => { const s = sched(ctx, st, dir); return s.list || null; });
    if (lists.some((l) => !l)) return null;
    const nexts = lists.map((l) => (ctx.isToday ? l.find((t) => t >= ctx.nowMin) : null));
    const hours = [...new Set(lists.flat().map((t) => Math.floor(t / 60)))].sort((a, b) => a - b);
    const curH = ctx.isToday ? Math.floor(ctx.nowMin / 60) : -1;
    const head = dirs.length > 1 ? `<tr class="tt-head"><th></th>${dirs.map((d) => `<th>${d === "toCampus" ? "大学行き" : "駅行き"}</th>`).join("")}</tr>` : "";
    return `<table class="tt ${st === "tobu" ? "tobu" : "jr"}">${head}${hours.map((h) =>
      `<tr${h === curH ? ' class="cur"' : ""} data-h="${h}"><th>${h}</th>${lists.map((l, i) => `<td>${l.filter((t) => Math.floor(t / 60) === h).map((t) => {
        const c = t === nexts[i] ? "hl" : ctx.isToday && t < ctx.nowMin ? "past" : "";
        return `<span class="${c}">${String(t % 60).padStart(2, "0")}</span>`;
      }).join("")}</td>`).join("")}</tr>`).join("")}</table>`;
  }

  function fullTable(ctx, sts, dirs) {
    if (ctx.diagram === "none" || ctx.diagram === "tbd") return unavailable(sched(ctx, sts[0], dirs[0]));
    let html = ctx.isToday ? `<p class="muted">出発済みの便は薄く表示しています。</p>` : "";
    for (const st of sts) {
      if (dirs.length > 1) {
        html += `<p class="sec ${st === "tobu" ? "tobu" : "jr"}">${icon("train", "xs")}${D.stations[st].name}</p>`;
        const t = ttTable(ctx, st, dirs);
        html += t || unavailable(sched(ctx, st, dirs[0]));
      } else {
        html += sec(st, dirs[0]);
        const t = ttTable(ctx, st, dirs);
        html += t || unavailable(sched(ctx, st, dirs[0]));
      }
    }
    return html;
  }

  const fares = () =>
    `<p class="ih">${icon("ticket", "xs")}<strong>運賃・利用券</strong></p>
     <table><tr><th>種類</th><th>料金</th><th>備考</th></tr>${D.fares.map((f) => `<tr><td>${f.name}</td><td>${f.price}</td><td>${f.note}</td></tr>`).join("")}</table>
     <p class="note">${icon("alert")}車内で現金は使えません。乗車前に利用券を購入してください。</p>`;

  const shops = () =>
    `<p class="ih">${icon("ticket", "xs")}<strong>利用券の販売場所</strong></p><table class="kv">${D.ticketShops.map((s) => `<tr><td>${s.place}</td><td>${s.items}</td></tr>`).join("")}</table>
     <p class="muted">学生は事前に学内の券売機での購入が推奨されています。</p>`;

  const terms = () =>
    `<p><strong>定期券の期間（2026年度）</strong> 1期分 2,000円</p><table>${D.terms.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>`;

  const boarding = () =>
    `<p class="ih">${icon("pin", "xs")}<strong>乗り場</strong></p>
     <table class="kv2">
       <tr><td>東武動物公園駅</td><td><strong>西口</strong>の発着所</td></tr>
       <tr><td>新白岡駅</td><td><strong>東口</strong>の乗車場所</td></tr>
       <tr><td>大学</td><td>埼玉キャンパス発着所（多目的講義棟にバス待合室）</td></tr>
     </table>
     <p><a href="${D.sources.info}" target="_blank" rel="noopener">公式サイトの乗り場地図 ${icon("external", "xs")}</a></p>`;

  const duration = () =>
    `<p><strong>所要時間</strong></p><table>${ST.map((k) => `<tr><td>${D.stations[k].name}（${D.stations[k].exit}）</td><td>約${D.stations[k].minutes}分</td></tr>`).join("")}</table>
     <p class="muted">${ST.map((k) => `${D.stations[k].short}: ${D.stations[k].lines}`).join("<br>")}</p>`;

  const contact = () =>
    `<p class="ih">${icon("phone", "xs")}<strong>お問い合わせ</strong></p>
     <p class="muted">スクールバスの運行について</p>
     <p><strong>${D.contact.name}</strong><br><a href="tel:${D.contact.tel.replace(/-/g, "")}">${D.contact.tel}</a></p>`;

  const calendar = (ctx) => {
    let h = `<p class="ih">${icon("calendar", "xs")}<span>${ctx.isToday ? "今日" : ""}${ctx.dateLabel}は<strong>${ctx.diagramLabel}</strong>です。</span></p>`;
    if (ctx.diagram === "none") h += `<p class="muted">バスは運行しません。</p>`;
    else if (ctx.diagram === "tbd") h += `<p class="muted">運行が未定です。直前に公式カレンダーを確認してください。</p>`;
    else {
      const dg = D.diagrams[ctx.diagram];
      if (dg.tobu) h += `<p class="muted">終バス：大学→東武動物公園駅 ${pad(dg.tobu.toStation.at(-1))}／大学→新白岡駅 ${pad(dg.shinshiraoka.toStation.at(-1))}</p>`;
    }
    h += `<p class="muted">2027年3月までの公式運行カレンダーを反映しています（変更の可能性あり）。<a href="${D.sources.schedule}" target="_blank" rel="noopener">公式カレンダー ${icon("external", "xs")}</a></p>`;
    return h;
  };

  const help = () =>
    `<p>NITスクールバスについて答えます。こんな聞き方ができます。</p>
     <ul style="margin:4px 0;padding-left:1.2em">
       <li>「次のバスは？」「東武動物公園駅から大学へ」</li>
       <li>「1限に間に合うのは？」「新白岡駅 3限」</li>
       <li>「4限終わりに帰りたい」「17時以降の帰り」</li>
       <li>「明日は運行してる？」「12/24の終バス」「1/9 1限」</li>
       <li>「終バス」「時刻表」「運賃」「定期」「乗り場」</li>
     </ul>`;

  // ---------- メイン ----------
  function answer(raw, baseCtx, mem) {
    const q = normalize(raw.trim());
    let dt = detectDate(q, baseCtx.now);
    const today0 = new Date(baseCtx.now.getFullYear(), baseCtx.now.getMonth(), baseCtx.now.getDate());
    let carried = false;
    if (dt) {
      mem.date = dt.getTime() === today0.getTime() ? null : dt; // 「今日」と言われたら引き継ぎを解除
    } else if (mem.date && mem.date >= today0) {
      dt = mem.date; carried = true; // 直前の質問の日付をそのまま使う
    }
    if (dt && dt.getTime() === today0.getTime()) dt = null;
    raw0 = (q.match(/明後日|あさって|明日|あした|あす|\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?|(来週|次の|今週)?\s*[日月火水木金土]曜/) || [""])[0];
    const ctx = dt ? baseCtx.forDate(dt) : baseCtx;
    ctxDate = (ctx.isToday ? "今日" : "") + ctx.dateLabel;
    const dayHead = `<p class="day-h">${icon("calendar", "xs")}<strong>${ctx.isToday ? "今日" : ""}${ctx.dateLabel}</strong><span class="diagram ${ctx.diagramClass || ""}">${ctx.diagramLabel}</span>${carried ? `<span class="muted">前の質問の日付で回答</span>` : ""}</p>`;
    const r = route(q, ctx, mem, !!dt && !carried);
    // 「25時」「13/45」のようにありえない日時は、黙って無視せずに一言そえる
    const badTime = (q.match(/(\d{1,2})\s*[:時]\s*(\d{1,2})?/) || []);
    const badDate = (q.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/) || []);
    let warn = "";
    if (badDate[0] && (+badDate[1] < 1 || +badDate[1] > 12 || +badDate[2] < 1 || +badDate[2] > 31)) warn = `「${badDate[0]}」は日付として読み取れなかったため、今日で答えています。`;
    else if (badTime[0] && !/[\/月]/.test(badTime[0]) && (+badTime[1] > 23 || +(badTime[2] || 0) > 59)) warn = `「${badTime[0]}」は時刻として読み取れなかったため、今の時刻で答えています。`;
    if (warn && !r.dateless) r.html = `<p class="note">${icon("alert")}${warn}</p>` + r.html;
    if (r.dateless) return r; // 運賃・乗り場など日付に関係ない答えには日付を付けない
    // 運休・未定の日は「駅を選ぶ」などの候補は意味がないので、次に運行する日を案内する
    if (ctx.diagram === "none" || ctx.diagram === "tbd") {
      const base = dt || today0, nx = new Date(base);
      let found = null;
      for (let i = 1; i <= 21 && !found; i++) {
        nx.setDate(nx.getDate() + 1);
        const c2 = baseCtx.forDate(new Date(nx));
        if (c2.diagram !== "none" && c2.diagram !== "tbd") found = c2;
      }
      const m = /時刻表|一覧/.test(q) ? "時刻表" : /終バス|最終/.test(q) ? "終バス" : /始発/.test(q) ? "始発" : "時刻表";
      r.chips = found ? [{ label: `次の運行日 ${found.dateLabel}の${m}`, q: `${found.dateLabel.replace(/（.）/, "")} ${m}` }] : [];
      r.noCarryChip = true;
    }
    const off = ctx.diagram === "none" || ctx.diagram === "tbd";
    r.html = (r.noHead || off ? "" : dayHead) + r.html;
    if (carried && !r.noCarryChip) (r.chips ||= []).push({ label: "今日のダイヤで聞く", q: `今日 ${raw}` });
    return r;
  }

  let raw0 = "";
  function route(q, ctx, mem, hasDate) {
    let sts = detectStations(q);
    const stated = sts.length > 0;
    if (!stated) sts = mem.station ? [mem.station] : ST;
    if (stated && sts.length === 1) mem.station = sts[0];
    let dir = detectDir(q);
    const dirs = dir ? [dir] : ["toCampus", "toStation"];
    const t = detectTime(q);
    const chipsSt = (base) => ST.map((k) => ({ label: `${D.stations[k].short}で`, q: `${D.stations[k].short} ${base}` }));

    if (!q) return { dateless: true, html: help() };
    if (hasDate && q.replace(/明後日|あさって|明日|あした|あす|今日|きょう|本日|\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?|(来週|次の|今週)?\s*[日月火水木金土]曜日?|は|の|[?？。、\s]/g, "") === "")
      return { noHead: true, html: calendar(ctx), chips: [{ label: "この日の時刻表", q: `${raw0} 時刻表` }, { label: "1限に間に合う", q: `${raw0} 1限` }] };
    if (/^(help|ヘルプ|使い方|何ができ|こんにち|はじめ|hi|hello)/.test(q)) return { dateless: true, html: help() };

    // 授業時限
    const pm = q.match(/([1-5])\s*(限|時限|コマ)/);
    if (pm) {
      const p = D.periods[+pm[1] - 1];
      const after = /後|終わ|おわ|帰|終了|あと/.test(q) || dir === "toStation";
      return {
        html: after ? periodAfter(ctx, p, sts) : periodArrive(ctx, p, sts),
        chips: [
          ...(!after && ctx.isToday && ctx.nowMin >= toMin(p.start) - 30 ? [{ label: `明日の${p.n}限`, q: `明日 ${p.n}限に間に合う` }] : []),
          after ? { label: "行きの便", q: `${p.n}限に間に合う` } : { label: `${p.n}限後の帰り`, q: `${p.n}限後 帰り` },
        ],
      };
    }
    if (/定期.*(期間|いつ|何期|期)|第\d+期/.test(q)) return { dateless: true, html: terms() };
    if (/どこで買|買え|購入|販売|売って|券売機|コンビニ/.test(q)) return { dateless: true, html: shops() };
    if (/運賃|料金|いくら|値段|円|定期|回数券|1回券|チケット|利用券|現金|払/.test(q))
      return { dateless: true, html: fares(), chips: [{ label: "販売場所", q: "どこで買える？" }, { label: "定期の期間", q: "定期の期間" }] };
    if (/乗り場|のりば|乗る場所|どこから乗|場所|西口|東口|待合/.test(q)) return { dateless: true, html: boarding() };
    if (/何分かか|かかる|所要|どのくらい|どれくらい/.test(q)) return { dateless: true, html: duration() };
    if (/問い?合わせ|電話|連絡|tel|nitクリエイト/.test(q)) return { dateless: true, html: contact() };
    if (/運休|休み|運行日|カレンダー|動いて|走って|運行|祝日|特別ダイヤ|ダイヤ|ある[?？]?$|あるか/.test(q)) return { noHead: true, html: calendar(ctx) };
    if (/終バス|最終|最後|終電|ラスト/.test(q))
      return { html: firstLast(ctx, sts, dir ? dirs : ["toStation"], true), chips: [{ label: "駅発の最終", q: "駅発の最終" }] };
    if (/始発|最初|一番早|朝一/.test(q))
      return { html: firstLast(ctx, sts, dir ? dirs : ["toCampus"], false) };
    if (/時刻表|一覧|全部|すべて|全便/.test(q))
      return { html: fullTable(ctx, sts, dirs), chips: stated ? [] : chipsSt("時刻表") };
    if (/次|つぎ|今から|いまから|すぐ|直近|何時|間に合|乗れ|来る|行き|帰り|バス|発|着|行|^\d/.test(q) || t != null || stated || dir) {
      const from = t != null ? t : ctx.isToday ? ctx.nowMin : 0;
      return {
        html: nextBuses(ctx, sts, dirs, from),
        chips: [{ label: "時刻表をすべて見る", q: `${stated ? D.stations[sts[0]].short + " " : ""}時刻表` }],
      };
    }
    return {
      dateless: true, // 答えられなかったときは日付・ダイヤを出さない
      html: `<p>すみません、うまく聞き取れませんでした。「次のバス」「2限に間に合う」「終バス」「運賃」のように聞いてみてください。</p>`,
      chips: [{ label: "使い方", q: "使い方" }],
    };
  }

  window.NITBot = { ttTable, answer, toMin, fmt, icon, esc };
})();
