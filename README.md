# monst-db

Cloudflare D1 上のデータベース `monst-db` の構築および、関連データの定期同期・クリーンアップを管理するリポジトリです。

VS Code の Dev Containers と Docker 環境での利用を前提としています。

## 1. 環境変数・Secrets 一覧

各環境で設定が必要な変数・シークレットの一覧です。

### ローカル環境（`.env`）

| 変数名                  | 用途                     | 取得元・備考                                                    |
| ----------------------- | ------------------------ | --------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Wrangler 認証用トークン  | Cloudflare ダッシュボードで発行（Account > D1 > Edit 権限など） |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare アカウント ID | Cloudflare ダッシュボードで確認                                 |

### GitHub リポジトリ（Secrets / Variables）

| 種別     | 変数名                        | 用途                                                        |
| -------- | ----------------------------- | ----------------------------------------------------------- |
| Secret   | `CLOUDFLARE_API_TOKEN`        | GitHub Actions からの Cloudflare 認証用トークン             |
| Secret   | `CLOUDFLARE_ACCOUNT_ID`       | GitHub Actions からの Cloudflare アカウント識別用 ID        |
| Secret   | `GOOGLE_SERVICE_ACCOUNT_JSON` | Google Sheets API 認証用のサービスアカウント鍵 JSON         |
| Secret   | `MONSTERS_SHEET_ID`           | モンスターデータ用スプレッドシート ID                       |
| Secret   | `EVENTS_SHEET_ID`             | イベントデータ用スプレッドシート ID                         |
| Variable | `EVENTS_KV_NAMESPACE_ID`      | イベント JSON を書き込む Cloudflare KV の Namespace ID      |
| Variable | `EVENTS_KV_KEY`               | KV の保存キー名（任意。未設定時は `monst_calendar_events`） |

### Cloudflare Workers（`monst-db-admin`）

| 種別   | 変数名         | 用途                                                                                   |
| ------ | -------------- | -------------------------------------------------------------------------------------- |
| Secret | `GITHUB_TOKEN` | GitHub Actions 起動用トークン（Actions の Read and write 権限を持つ Fine-grained PAT） |

## 2. 初期セットアップ

### 1. 環境変数の作成

`.env.example` をコピーして `.env` を作成し、前項の値を設定します。

```bash
cp .env.example .env
```

### 2. コンテナの起動と認証確認

ホスト側のターミナルでコンテナをビルド・起動します。

```bash
docker compose up -d --build
```

起動後に `.env` を編集した場合は、以下のコマンドで環境変数を再反映します。

```bash
docker compose up -d --force-recreate
```

コンテナ内のターミナルを開き、Cloudflare の認証状態を確認します。

```bash
npx wrangler whoami
```

### 3. D1 データベースの作成

コンテナ内でデータベースを作成します。対話プロンプトではローカル開発時のリモート接続を `N` にすることを推奨します。

```bash
npx wrangler d1 create monst-db
```

出力された `database_id` が `wrangler.jsonc` に反映されていることを確認してください。

### 4. テーブル作成とサンプルデータ投入

先にローカル環境で動作確認し、問題なければリモートへ反映します。リモート実行時に確認プロンプトが出た場合は `Y` を入力します。

```bash
# ローカル D1
npm run d1:init:local
npm run d1:seed:local

# リモート D1
npm run d1:init:remote
npm run d1:seed:remote
```

## 3. 機能別運用ガイド

### 共通準備：Google サービスアカウントの作成

モンスター同期とイベント同期で共通して使用します。

1. Google Cloud コンソールでプロジェクトを選択または作成し、Google Sheets API を有効化します。
2. 「IAM と管理」＞「サービスアカウント」からサービスアカウントを作成し、JSON 鍵を発行します。特別な IAM ロールは不要です。
3. 発行した JSON の内容を GitHub Secrets の `GOOGLE_SERVICE_ACCOUNT_JSON` に登録します。

---

### 機能 A：モンスターデータ同期（`monsters`）

#### 概要

Google スプレッドシートのデータを取得して SQL 化し、D1 の `monsters` テーブルへ反映します。

#### 事前準備

1. スプレッドシートのアクセス権を「制限付き」にし、自分は「編集者」、サービスアカウントのメールアドレスを「閲覧者」として共有します。
2. シート `monsters` の列構成を `samples/monsters-sheet-sample.csv` に揃えます（1行目はラベル行）。
3. GitHub Secrets に `MONSTERS_SHEET_ID` を登録します。

#### 手動実行・メンテナンスコマンド

```bash
# ローカルでの取得・反映テスト
GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' MONSTERS_SHEET_ID="your_spreadsheet_id" npm run sheet:to-sql
npm run d1:apply-csv:local

# リモート D1 のデータ検索
npx wrangler d1 execute monst-db --remote --command="SELECT * FROM monsters WHERE name LIKE '%ルシ%';"

# リモート D1 の不要レコード削除（INSERT OR REPLACE 運用では削除行が自動消去されないため手動で実行）
npx wrangler d1 execute monst-db --remote --command="DELETE FROM monsters WHERE id = 1;"
```

#### スキーマ変更時の再作成

`schema.sql` の列構成を変更した場合は、既存テーブルを削除してから再作成します。実行前にスプレッドシート側に最新データがあることを確認してください。

```bash
# ローカル D1
npx wrangler d1 execute monst-db --local --command="DROP TABLE IF EXISTS monsters;"
npm run d1:init:local

# リモート D1
npx wrangler d1 execute monst-db --remote --command="DROP TABLE IF EXISTS monsters;"
npm run d1:init:remote
```

---

### 機能 B：共有 URL クリーンアップ（`shares`）

#### 概要

各ツールの共有条件データを保存する `shares` テーブルから、有効期限切れのレコードを物理削除します。有効期限は `monst/` リポジトリ側で定義されており、期限切れデータは取得時に `404` として扱われます。

#### 事前準備

追加の外部連携設定は不要です。

#### 手動実行コマンド

```bash
# ローカル D1 の期限切れデータ削除
npm run d1:cleanup-shares:local

# リモート D1 の期限切れデータ削除
npm run d1:cleanup-shares:remote
```

---

### 機能 C：イベントカレンダー同期（`events` / KV）

#### 概要

Google スプレッドシートの有効なイベントデータを JSON 化し、Cloudflare KV に書き込みます。配信用 API はフロントエンド側からこの KV を参照します。

#### 事前準備

1. スプレッドシートのアクセス権を「制限付き」にし、サービスアカウントのメールアドレスを「閲覧者」として共有します。
2. シート `events` の列構成を `samples/events-sheet-sample.csv` に揃えます（1行目はラベル行）。
3. GitHub Secrets に `EVENTS_SHEET_ID` を登録します。
4. GitHub Variables に `EVENTS_KV_NAMESPACE_ID` を登録します。必要に応じて `EVENTS_KV_KEY` も設定してください。

#### 手動実行コマンド

```bash
# ローカルでの JSON 生成テスト（tmp/events.json に出力）
GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' EVENTS_SHEET_ID="your_spreadsheet_id" npm run events:build-json
```

## 4. 定期実行と日常操作

### Cloudflare Workers による定期実行

定期実行は Cloudflare Workers の `monst-db-admin` がスケジュールに従って GitHub Actions ワークフローを起動することで実現しています。

| 機能                    | 起動されるワークフロー                 | Worker ジョブ                   |
| ----------------------- | -------------------------------------- | ------------------------------- |
| モンスターデータ同期    | `.github/workflows/sync-monsters.yml`  | `worker/jobs/sync-monsters.ts`  |
| 共有 URL クリーンアップ | `.github/workflows/cleanup-shares.yml` | `worker/jobs/cleanup-shares.ts` |
| イベントカレンダー同期  | `.github/workflows/sync-events.yml`    | `worker/jobs/sync-events.ts`    |

`wrangler.jsonc` や `worker/` 配下のスケジュール・ジョブを変更した場合は、コンテナ内でデプロイを実行します。

```bash
npx wrangler deploy
```

### コンテナの停止

作業終了後、ホスト側のターミナルでコンテナを停止します。

```bash
docker compose down
```

## ライセンス

ライセンスの詳細は `LICENSE` ファイルをご確認ください。
