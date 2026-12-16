# monst-db

Cloudflare D1 上のDB（`monst-db`）を作成・初期化・データ投入するための管理用リポジトリです。

Docker 環境のみで `wrangler` コマンドを実行できます。

本手順は、VS Code の Dev Containers を利用している前提で記載しています。

## セットアップ手順

### 1. 環境変数（`.env`）の作成

`.env.example` をコピーして `.env` を作成し、Cloudflare の API トークンとアカウント ID を設定します。

```bash
cp .env.example .env
```

- `CLOUDFLARE_API_TOKEN`: Cloudflare ダッシュボードで発行した API トークン（権限: `Account > D1 > Edit` など）
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare ダッシュボードで確認できるアカウント ID

※ `.env` は `.gitignore` 対象のため Git にはコミットされません。

### 2. Docker コンテナのビルド＆起動

ホスト側（WSL 等）でコンテナをビルド・起動し、コンテナを開きます。

```bash
docker compose up -d --build
```

※ 起動後に `.env` を編集した場合は `docker compose up -d --force-recreate` などで環境変数を再反映してください。

コンテナ内ターミナルで認証が通っているか確認します。

```bash
npx wrangler whoami
```

### 3. D1 データベースの作成

コンテナ内ターミナルで D1 データベース `monst-db` を作成します。

```bash
npx wrangler d1 create monst-db
```

対話プロンプトでは、バインディング名の指定や設定ファイルへの自動追記を聞かれます（ローカル開発でリモート接続にするかは基本 `N` 推奨）。 コマンド出力に表示される `database_id` が `wrangler.jsonc` に反映されているか確認します。

### 4. テーブル作成・サンプルデータ投入

コンテナ内ターミナルで、まずはローカル環境で動作確認し、問題なければリモート（本番 D1）へ反映します。

```bash
# ローカル D1 にテーブル一括作成・サンプル投入
npm run d1:init:local
npm run d1:seed:local

# リモート D1 にテーブル一括作成・サンプル投入
npm run d1:init:remote
npm run d1:seed:remote
```

※ `remote` 実行時は確認プロンプト（`Y/n`）が表示される場合があるため、`Y` を入力して進めます。

## モンスターデータ運用（`monsters`）

### Google スプレッドシート連携（GitHub Actions）

Google スプレッドシートにデータを書いておけば、GitHub Actions から取り込んで SQL 化・DB 反映できます。

1. Google Cloud コンソール（`https://console.cloud.google.com/`）でプロジェクトを選択/作成し、**Google Sheets API** を有効化します。
2. 「IAM と管理」＞「サービスアカウント」からサービスアカウントを作成し、JSON 鍵を発行します（特別な IAM ロールは不要です）。
3. スプレッドシート（`id,name,sub_label,base_hp,base_atk,base_spd,battle_type,max_lv,shot_skill,assist_skill,updated_at` の列構成）は「制限付き」にし、自分は「編集者」、サービスアカウントのメールアドレスを「閲覧者」として共有します。
4. GitHub リポジトリの Secrets に `GOOGLE_SERVICE_ACCOUNT_JSON` と `MONSTERS_SHEET_ID` を登録すると、GitHub Actions により最新データが取り込まれます。

ローカルで手動テストしたいときは以下のコマンドが使えます。

```bash
GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' MONSTERS_SHEET_ID="your_spreadsheet_id" npm run sheet:to-sql
npm run d1:apply-csv:local
```

※ `sql/monsters.csv` と `sql/from-csv.sql` は `.gitignore` 対象のため Git にはコミットされません。

### データ確認・行削除（remote）

データ確認の例:

```bash
npx wrangler d1 execute monst-db --remote --command="SELECT * FROM monsters WHERE name LIKE '%ルシ%';"
```

リモート D1 の行を削除する例（`INSERT OR REPLACE` 運用ではシート側の行を削除しても D1 の行は残るため、不要レコードは明示的に削除します）:

```bash
# 指定した id の行を削除
npx wrangler d1 execute monst-db --remote --command="DELETE FROM monsters WHERE id = 1;"

# 複数 id をまとめて削除
npx wrangler d1 execute monst-db --remote --command="DELETE FROM monsters WHERE id IN (1, 2, 3);"

# 条件を指定して削除（例: 特定の name に一致する行）
npx wrangler d1 execute monst-db --remote --command="DELETE FROM monsters WHERE name = 'テストモンスター';"
```

※ `WHERE` 句を付けずに `DELETE FROM monsters;` を実行すると全行削除になるため注意してください。削除後は `SELECT` で対象行が消えていることを確認します。

### スキーマ変更時のテーブル削除・再作成

`schema.sql` の列構成を変更した場合は、既存テーブルを削除してから `d1:init` を再実行します。

```bash
# ローカル D1 のテーブル削除・再作成
npx wrangler d1 execute monst-db --local --command="DROP TABLE IF EXISTS monsters;"
npm run d1:init:local

# リモート D1 のテーブル削除・再作成
npx wrangler d1 execute monst-db --remote --command="DROP TABLE IF EXISTS monsters;"
npm run d1:init:remote
```

※ `DROP TABLE` を実行すると対象テーブル内のデータはすべて削除されるため、実行前にスプレッドシート側に最新データがあることを確認してください。

## 共有URL機能（`shares`）

各ツールの共有条件データを保存する `shares` テーブルの管理手順です。

- **有効期限とアクセス時の扱い**:

  共有データの有効期限は `monst/` リポジトリ側で定義されています。期限切れデータは取得時に `404` として扱われます。

- **クリーンアップ**:

  GitHub Actions により期限切れレコードが物理削除されます。

手動で期限切れ共有データを削除したいときは、以下のコマンドを使用します。

```bash
# ローカル D1 の期限切れ共有データを削除
npm run d1:cleanup-shares:local

# リモート D1 の期限切れ共有データを削除
npm run d1:cleanup-shares:remote
```

## イベントカレンダー運用（`events` / KV）

Google スプレッドシート（`events` シート）の有効なイベントデータを JSON 化し、GitHub Actions（`sync-events.yml`）経由で Cloudflare KV に書き込む構成です。配信用 API はフロントエンド側から KV を参照して提供します。

### 必要な設定と環境変数

1. スプレッドシート（`events` シート）を「制限付き」にし、サービスアカウントのメールアドレスを「閲覧者」として共有します。
2. GitHub リポジトリの **Secrets** に `EVENTS_SHEET_ID` を追加します（`GOOGLE_SERVICE_ACCOUNT_JSON`、`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` は既存のものを利用）。
3. GitHub リポジトリの **Variables** に `EVENTS_KV_NAMESPACE_ID` を設定します（キー名を変更したい場合のみ `EVENTS_KV_KEY` も設定。未設定時は `monst_calendar_events` を使用）。
4. `wrangler.jsonc` の `triggers.crons` と `worker/jobs/sync-events.ts` に定期実行ジョブを追加しています（実行時刻を変更したい場合は両方を合わせて調整）。

### ローカルでの JSON 生成テスト

```bash
GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' EVENTS_SHEET_ID="your_spreadsheet_id" npm run events:build-json
```

※ `tmp/events.json` は一時出力のため Git にはコミットしないようにしてください（`.gitignore` に追加済）。

## コンテナの停止

ホスト側ターミナルで実行します。

```bash
docker compose down
```

## 定期実行

定期実行は Cloudflare Workers（`monst-db-admin`）に任せていて、スケジュールに合わせて自動で GitHub Actions を起動しています。

Worker 側のシークレットには `GITHUB_TOKEN`（`Actions: Read and write` の Fine-grained PAT）を入れています。

`wrangler.jsonc` や `worker/` 配下のスケジュール・ジョブを変更した際は、Dev Container のターミナルから `npx wrangler deploy` を実行して反映してください。

## ライセンス

本プロジェクトのライセンスについては `LICENSE` ファイルをご確認ください。
