// bot.js が返す HTML を Discord 用の Markdown に変換
export function htmlToDiscord(html) {
  let s = html;
  s = s.replace(/<svg[\s\S]*?<\/svg>/g, "");
  // 時刻チップ: 過ぎた便は省略、強調は太字
  s = s.replace(/<div class="times">([\s\S]*?)<\/div>/g, (_, inner) => {
    const items = [...inner.matchAll(/<span class="([^"]*)">([^<]*)<\/span>/g)];
    const past = items.filter((m) => m[1].includes("past")).length;
    const list = items.filter((m) => !m[1].includes("past"))
      .map((m) => (m[1].includes("hl") ? `**\`${m[2]}\`**` : `\`${m[2]}\``)).join(" ");
    return `${list || "（本日分は終了）"}${past ? `\n-# 出発済み ${past}便は省略` : ""}\n`;
  });
  // 時×分 の時刻表: 「`8時` 55 ｜ 45」、出発済みは省略
  s = s.replace(/<table class="tt[^"]*">([\s\S]*?)<\/table>/g, (_, inner) => {
    let past = 0, head = "";
    const lines = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => {
      if (/tt-head|<th><\/th>/.test(r[0])) { head = [...r[1].matchAll(/<th>([^<]+)<\/th>/g)].map((m) => m[1]).join(" ｜ "); return ""; }
      const h = (r[1].match(/<th>(\d+)<\/th>/) || [])[1];
      const cols = [...r[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((td) =>
        [...td[1].matchAll(/<span class="([^"]*)">(\d+)<\/span>/g)].filter((m) => (m[1].includes("past") ? (past++, false) : true))
          .map((m) => (m[1].includes("hl") ? `**${m[2]}**` : m[2])).join(" ") || "-");
      return cols.every((c) => c === "-") ? "" : `\`${String(h).padStart(2, " ")}時\` ${cols.join(" ｜ ")}`;
    }).filter(Boolean);
    return `${head ? `-# 時 ｜ ${head}\n` : ""}${lines.join("\n") || "（本日分は終了）"}${past ? `\n-# 出発済み ${past}便は省略` : ""}\n`;
  });
  // 表: 1行ずつ「・A ｜ B」
  s = s.replace(/<table>([\s\S]*?)<\/table>/g, (_, inner) => {
    const rows = [...inner.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) =>
      [...r[1].matchAll(/<t[dh]>([\s\S]*?)<\/t[dh]>/g)].map((c) => c[1].replace(/<[^>]+>/g, "").trim()));
    return "\n" + rows.filter((r) => !/^(種類|区間)$/.test(r[0])).map((r) => `・${r.join(" ｜ ")}`).join("\n") + "\n";
  });
  s = s.replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, (_, h, t) => `[${t.replace(/<[^>]+>/g, "").trim()}](${h})`);
  s = s.replace(/<span class="big">([\s\S]*?)<\/span>/g, "**$1**");
  s = s.replace(/<strong>([\s\S]*?)<\/strong>/g, (_, t) => `**${t.replace(/<[^>]+>/g, "").trim()}**`);
  s = s.replace(/(?:過ぎた便は薄く表示しています。|出発済みの便は薄く表示しています。)/g, "");
  s = s.replace(/<p class="sec (tobu|jr)">([\s\S]*?)<\/p>/g, (_, k, t) => `\n\n**${t.replace(/<[^>]+>/g, "").trim()}**\n`);
  s = s.replace(/<p class="day-h">([\s\S]*?)<\/p>/g, (_, t) => `-# ${t.replace(/<\/strong>/, "・").replace(/<[^>]+>/g, "").trim()}\n`);
  s = s.replace(/<p class="(muted|note)">([\s\S]*?)<\/p>/g, "\n-# $2\n");
  s = s.replace(/<li>([\s\S]*?)<\/li>/g, "\n・$1");
  s = s.replace(/<\/p>|<br>|<\/ul>/g, "\n");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
  s = s.replace(/\*\*\*\*/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{2,}(-# )/g, "\n$1").replace(/\n{3,}/g, "\n\n").trim();
  return s.length > 4000 ? s.slice(0, 3990) + "\n…" : s;
}
