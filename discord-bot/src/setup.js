// サイト用の data.js / bot.js は window を前提にしているので、Workers でも動くようにする
globalThis.window = globalThis;
