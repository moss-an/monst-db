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

- `CLOUDFLARE_API_TOKEN`: Cloudflare ダッシュボードで発行した API トークン（権限: `Account > D1 > Edit`）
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

対話プロンプトでは、バインディング名の指定や設定ファイルへの自動追記を聞かれます（ローカル開発でリモート接続にするかは基本 `N` 推奨）。
コマンド出力に表示される `database_id` が `wrangler.jsonc` に反映されているか確認します。

### 4. テーブル作成・サンプルデータ投入

コンテナ内ターミナルで、まずはローカル環境で動作確認し、問題なければリモート（本番 D1）へ反映します。

```bash
# ローカル D1 にテーブル一括作成（monsters / status_shares）・サンプル投入
npm run d1:init:local
npm run d1:seed:local

# リモート（Cloudflare 本番 D1）にテーブル一括作成（monsters / status_shares）・サンプル投入
npm run d1:init:remote
npm run d1:seed:remote
```

※ `sql/schema.sql` は `monsters` と `status_shares` の両方を `CREATE TABLE IF NOT EXISTS` で定義しているため、既存テーブルやデータを維持したまま一括適用できます。
※ `remote` 実行時は確認プロンプト（`Y/n`）が表示される場合があるため、`Y` を入力して進めます。

## モンスターデータ運用（`monsters`）

### Google スプレッドシート連携（GitHub Actions）

Google スプレッドシートにデータを書いておけば、GitHub Actions から自動で取り込んで SQL 化・DB 反映できます。

- スプレッドシートは `id,name,sub_label,base_hp,base_atk,base_spd` の列構成にし、共有リンクで読める状態にしておきます。
- GitHub リポジトリの Secrets に `SHEET_CSV_URL` を登録すると、定期実行や手動実行でスプレッドシートから最新データが取り込まれます。

ローカルで手動テストしたいときは以下のコマンドが使えます。

```bash
SHEET_CSV_URL="https://docs.google.com/spreadsheets/d/..." npm run sheet:to-sql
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

## 共有URL機能（`status_shares`）

ステータス計算ツールの共有条件データを保存する `status_shares` テーブルの管理手順です。

- **有効期限とアクセス時の扱い**:
  共有データの有効期限は `monst/` リポジトリ側で定義されています。期限切れデータは取得時に `404` として扱われます。
- **定期クリーンアップ**:
  GitHub Actions ワークフロー（`.github/workflows/cleanup-shares.yml`）で期限切れレコードを物理削除します。GitHub Actions 画面から手動実行も可能です。

手動で期限切れ共有データを削除したいときは、以下のコマンドを使用します。

```bash
# ローカル D1 の期限切れ共有データを削除
npm run d1:cleanup-shares:local

# リモート D1 の期限切れ共有データを削除
npm run d1:cleanup-shares:remote
```

## コンテナの停止

ホスト側ターミナルで実行します。

```bash
docker compose down
```
