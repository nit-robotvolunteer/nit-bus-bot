# NITバス案内チャット Discord bot（Cloudflare Workers）

サイトと同じ `js/data.js` と `js/bot.js` を使います。時刻を更新すればサイトとbotの両方に反映されます。
サーバー不要・無料枠で動きます。

## 2つの使い方（同じWorkerで両方使えます）
- **専用チャンネル型**：決めたチャンネルに普通に「次のバスは？」と書くと、1分以内に返信します
- **スラッシュコマンド型**：どのチャンネルでも `/bus` `/next` で即答します

## コマンド
- `/bus 質問:2限に間に合う` … サイトのチャットと同じ質問ができる（「明日 終バス」「12/24」「運賃」など）
- `/next 駅:新白岡` … 今から乗れる次のバス
- 回答の下のボタンで関連する質問を続けて聞ける

## セットアップ手順

### 1. Discord でアプリを作る
1. https://discord.com/developers/applications →「New Application」→ 名前（例: NITバス案内チャット）
2. 「General Information」で **APPLICATION ID** と **PUBLIC KEY** を控える
3. 「Bot」→「Reset Token」で **TOKEN** を控える（他人に見せない）

### 2. Cloudflare Workers にデプロイ
1. このフォルダごと GitHub に push（サイトと同じリポジトリでOK）
2. Cloudflare →「Workers & Pages」→「作成」→ Workers の「リポジトリをインポート」→ リポジトリを選択
3. 「詳細設定」の **ルートディレクトリ** を `discord-bot` にしてデプロイ
4. デプロイしたWorkerの「設定」→「変数とシークレット」で、次の4つを **シークレット** として追加
   | 名前 | 値 |
   |---|---|
   | `DISCORD_PUBLIC_KEY` | 1-2 の PUBLIC KEY |
   | `DISCORD_APP_ID` | 1-2 の APPLICATION ID |
   | `DISCORD_TOKEN` | 1-3 の TOKEN |
   | `REGISTER_KEY` | 自分で決めた長めの合言葉（コマンド登録用） |
5. Worker の URL（例: `https://nit-bus-discord.xxxx.workers.dev`）を控える

### 3. Discord と Worker をつなぐ
1. Developer Portal の「General Information」→ **INTERACTIONS ENDPOINT URL** に Worker の URL を入れて保存
   （保存時にDiscordが接続テストをします。失敗する場合はPUBLIC KEYのシークレットを確認）
2. ブラウザで `https://<WorkerのURL>/register?key=<REGISTER_KEY>` を開く →「コマンドを登録しました」と出ればOK

### 4. サーバーに追加
1. Developer Portal「OAuth2」→「URL Generator」→ SCOPES で `applications.commands` にチェック
2. 下に出たURLを開いて、追加したいサーバーを選ぶ

### 5. 専用チャンネル型を使う
1. Developer Portal「Bot」→ **MESSAGE CONTENT INTENT** をON（書き込みの文面を読むために必要）
2. Developer Portal「OAuth2」→「URL Generator」で SCOPES に `bot` と `applications.commands`、
   BOT PERMISSIONS に「View Channels」「Send Messages」「Read Message History」「Embed Links」をチェック → URLを開いてサーバーに追加し直す
3. Discordの設定 →「詳細設定」→「開発者モード」をON → 専用チャンネルを右クリック →「チャンネルIDをコピー」
4. `wrangler.toml` の `CHANNEL_IDS = ""` にそのIDを入れて push（複数ならカンマ区切り）
5. 専用チャンネルで「次のバスは？」と書いて、1分以内に返信が来ればOK

仕組み：Workerが1分ごとに（Cron Triggers）そのチャンネルの最新50件を読み、まだ返信していない直近10分の書き込みに返信します。
常時接続のサーバーがいらない代わりに、返信まで最大1分ほどかかります。

### 6. スラッシュコマンドを専用チャンネルだけに制限する（任意）
サーバー設定 →「連携サービス」→ このbot →「チャンネル」で、使わせたいチャンネルだけを許可します。

## 時刻の更新
`../js/data.js` を編集して push すると、サイトもbotも自動で作り直されます。
コマンドの内容（`src/index.js` の COMMANDS）を変えたときだけ、もう一度 `/register` を開いてください。
