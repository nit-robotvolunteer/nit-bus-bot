import "./setup.js";
import "../../js/data.js";
import "../../js/bot.js";
import { htmlToDiscord } from "./format.js";

const D = globalThis.NIT_DATA, B = globalThis.NITBot;
const WD = "日月火水木金土";
const COLOR = 0x0b5cad;

// ---- 日本時間で ctx を作る（Workers は UTC なので +9h した時刻を「ローカル」として扱う）----
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function diagramFor(d) {
  const row = D.calendar[ymd(d).slice(0, 7)];
  return row ? D.calendarCodes[row.split(" ")[d.getDate() - 1]] || "tbd" : "tbd";
}
function labelFor(k) {
  if (k === "none") return "運休";
  if (k === "tbd") return "未定";
  const g = D.diagrams[k];
  return /終バス|12\//.test(g.note || "") ? `${g.label}（${g.note}）` : g.label;
}
function ctxFor(day, now) {
  const isToday = ymd(day) === ymd(now), diagram = diagramFor(day);
  return {
    now, isToday, nowMin: isToday ? now.getHours() * 60 + now.getMinutes() : -1,
    diagram, diagramLabel: labelFor(diagram),
    dateLabel: `${day.getMonth() + 1}/${day.getDate()}（${WD[day.getDay()]}）`,
    forDate: (d) => ctxFor(d, now),
  };
}
function jstNow() {
  const u = new Date(Date.now() + 9 * 3600e3);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes());
}

// ---- 応答メッセージを作る ----
function reply(question) {
  const now = jstNow(), c = ctxFor(now, now);
  const r = B.answer(question || "使い方", c, {});
  const buttons = (r.chips || []).slice(0, 4).map((ch) => ({
    type: 2, style: 2, label: ch.label.slice(0, 80), custom_id: ("q:" + ch.q).slice(0, 100),
  }));
  buttons.push({ type: 2, style: 5, label: "サイトで見る", url: D.siteUrl || D.sources.schedule });
  return {
    embeds: [{
      title: question ? `Q. ${question}`.slice(0, 256) : "NITバス案内チャット",
      description: htmlToDiscord(r.html),
      color: COLOR,
      footer: { text: `今日 ${c.dateLabel}・${c.diagramLabel}｜非公式案内・最新情報は大学公式サイトで` },
    }],
    components: [{ type: 1, components: buttons }],
    allowed_mentions: { parse: [] },
  };
}

// ---- Discord の署名検証（Ed25519）----
const hex = (h) => new Uint8Array(h.match(/../g).map((b) => parseInt(b, 16)));
async function verify(req, body, pub) {
  const sig = req.headers.get("x-signature-ed25519"), ts = req.headers.get("x-signature-timestamp");
  if (!sig || !ts) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(pub), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
  } catch { return false; }
}

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });

// ---- スラッシュコマンド定義 ----
const COMMANDS = [
  {
    name: "bus", description: "NITスクールバスについて質問する",
    options: [{ type: 3, name: "質問", description: "例: 次のバス / 2限に間に合う / 明日 終バス / 運賃", required: false }],
  },
  {
    name: "next", description: "今から乗れる次のバス",
    options: [{ type: 3, name: "駅", description: "駅を選ぶ", required: false,
      choices: [{ name: "東武動物公園", value: "東武動物公園" }, { name: "新白岡", value: "新白岡" }] }],
  },
];

// ---- 専用チャンネル型：1分ごとにチャンネルを確認して、未返信の書き込みに返事する ----
const API = "https://discord.com/api/v10";
const snowTime = (id) => Number((BigInt(id) >> 22n) + 1420070400000n);
async function pollChannel(env, channelId) {
  const H = { authorization: `Bot ${env.DISCORD_TOKEN}`, "content-type": "application/json" };
  const r = await fetch(`${API}/channels/${channelId}/messages?limit=50`, { headers: H });
  if (!r.ok) { console.log("read failed", channelId, r.status, await r.text()); return; }
  const msgs = await r.json(); // 新しい順
  const replied = new Set(msgs.filter((m) => m.author.id === env.DISCORD_APP_ID && m.message_reference)
    .map((m) => m.message_reference.message_id));
  const since = Date.now() - 10 * 60e3; // 直近10分だけ（初回やbot停止明けに古い投稿へ一斉返信しない）
  const todo = msgs.filter((m) => !m.author.bot && m.type === 0 && m.content && m.content.trim()
    && !replied.has(m.id) && snowTime(m.id) >= since).reverse();
  for (const m of todo.slice(0, 5)) {
    const q = m.content.replace(/<@!?\d+>/g, "").trim().slice(0, 200);
    const body = { ...reply(q), message_reference: { message_id: m.id, fail_if_not_exists: false } };
    const w = await fetch(`${API}/channels/${channelId}/messages`, { method: "POST", headers: H, body: JSON.stringify(body) });
    if (!w.ok) console.log("send failed", w.status, await w.text());
  }
}

export default {
  async scheduled(event, env, ctx) {
    const ids = (env.CHANNEL_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
    ctx.waitUntil(Promise.all(ids.map((id) => pollChannel(env, id))));
  },

  async fetch(req, env) {
    const url = new URL(req.url);

    // コマンド登録: https://<worker>/register?key=<REGISTER_KEY>
    if (req.method === "GET" && url.pathname === "/register") {
      if (!env.REGISTER_KEY || url.searchParams.get("key") !== env.REGISTER_KEY) return new Response("forbidden", { status: 403 });
      const r = await fetch(`https://discord.com/api/v10/applications/${env.DISCORD_APP_ID}/commands`, {
        method: "PUT",
        headers: { "content-type": "application/json", authorization: `Bot ${env.DISCORD_TOKEN}` },
        body: JSON.stringify(COMMANDS),
      });
      return new Response(r.ok ? "コマンドを登録しました。Discordで /bus を試してください。" : `登録失敗: ${r.status} ${await r.text()}`,
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (req.method === "GET") return new Response("NIT bus bot is running.", { headers: { "content-type": "text/plain" } });
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

    const body = await req.text();
    if (!(await verify(req, body, env.DISCORD_PUBLIC_KEY))) return new Response("bad signature", { status: 401 });
    const it = JSON.parse(body);

    if (it.type === 1) return json({ type: 1 }); // PING

    if (it.type === 2) { // スラッシュコマンド
      const opt = (it.data.options || [])[0];
      const q = it.data.name === "next" ? `${opt ? opt.value + " " : ""}次のバス` : (opt && opt.value) || "";
      return json({ type: 4, data: reply(q) });
    }
    if (it.type === 3) { // ボタン
      const q = (it.data.custom_id || "").replace(/^q:/, "");
      return json({ type: 4, data: reply(q) });
    }
    return json({ error: "unknown" }, 400);
  },
};
