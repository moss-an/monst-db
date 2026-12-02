import fs from "node:fs";
import path from "node:path";

function parseArgs(argv: string[]) {
  let url = process.env.SHEET_CSV_URL || "";
  let outPath = path.resolve("sql/monsters.csv");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--url" || arg === "-u") && argv[i + 1]) {
      url = argv[++i];
    } else if ((arg === "--out" || arg === "-o") && argv[i + 1]) {
      outPath = path.resolve(argv[++i]);
    }
  }

  return { url, outPath };
}

function buildExportCsvUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("SHEET_CSV_URL または --url が指定されていません。");
  }

  // すでに export?format=csv や /pub?output=csv 形式ならそのまま使う
  if (trimmed.includes("format=csv") || trimmed.includes("output=csv")) {
    return trimmed;
  }

  // スプレッドシートの編集URL（/d/<SHEET_ID>/edit...）から export CSV URL を組み立てる
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) {
    return trimmed;
  }

  const sheetId = match[1];
  const gidMatch = trimmed.match(/[?&#]gid=([0-9]+)/);
  const gidQuery = gidMatch ? `&gid=${gidMatch[1]}` : "";
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidQuery}`;
}

async function main() {
  const { url, outPath } = parseArgs(process.argv.slice(2));
  const exportUrl = buildExportCsvUrl(url);

  const res = await fetch(exportUrl, {
    headers: {
      "User-Agent": "monst-db-sync/1.0",
      Accept: "text/csv, */*",
    },
  });

  if (!res.ok) {
    throw new Error(
      `CSV の取得に失敗しました: HTTP ${res.status} ${res.statusText}`,
    );
  }

  const text = await res.text();

  // 非公開や共有設定不備で HTML ログイン画面が返ってきた場合の検知
  const head = text.trimStart().slice(0, 120).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) {
    throw new Error(
      "HTML ページが返されました。スプレッドシートの共有設定（「リンクを知っている全員が閲覧可」）または公開設定を確認してください。",
    );
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, text.replace(/^\uFEFF/, ""), "utf8");
  console.info(`CSV を保存しました: ${outPath}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
