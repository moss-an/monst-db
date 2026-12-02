# monst-db

Cloudflare D1 上のモンスターステータスDB（`monst-db`）を作成・初期化・データ投入するための管理用リポジトリです。

Docker 環境のみで `wrangler` コマンドを実行できます。

本手順は、VS Code の Dev Containers を利用している前提で記載しています。

## ディレクトリ構成

```text
monst-db/
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── .gitignore
├── package.json
├── wrangler.jsonc
├── README.md
└── sql/
    ├── schema.sql
    └── seed-sample.sql
```

## セットアップ手順

### 1. 環境変数（`.env`）の作成

`.env.example` をコピーして `.env` を作成し、Cloudflare の API トークンとアカウント ID を設定します。

```bash
cp .env.example .env
```

- `CLOUDFLARE_API_TOKEN`: Cloudflare ダッシュボードで発行した API トークン（権限: `Account > D1 > Edit`）
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare ダッシュボードで確認できるアカウント ID

### 2. Docker コンテナのビルド＆起動

Dev Containers でコンテナをビルド、または以下コマンドを実行します。

```bash
docker compose up -d --build
```

認証が通っているか確認します。

```bash
npx wrangler whoami
```

### 3. D1 データベースの作成

Cloudflare 上に D1 データベース `monst-db` を作成します。

```bash
npx wrangler d1 create monst-db
```

コマンド出力に表示される `database_id` をコピーし、`wrangler.jsonc` の `"database_id"` に貼り付けて保存します。（wrangler からインタラクティブに保存するか質問されるのでそちらでも可）

### 4. テーブル作成・サンプルデータ投入

まずはローカル環境で動作確認し、問題なければリモート（本番 D1）へ反映します。

```bash
# ローカル D1 にテーブル作成・サンプル投入
npm run d1:init:local
npm run d1:seed:local

# リモート（Cloudflare 本番 D1）にテーブル作成・サンプル投入
npm run d1:init:remote
npm run d1:seed:remote
```

### 5. データ確認

```bash
npx wrangler d1 execute monst-db --remote --command="SELECT * FROM monsters WHERE name LIKE '%ルシ%';"
```

## コンテナの停止

```bash
docker compose down
```
