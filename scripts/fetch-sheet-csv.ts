import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

interface CliOptions {
  sheetUrlOrId: string;
  range: string;
  outPath: string;
}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function parseArgs(argv: string[]): CliOptions {
  let sheetUrlOrId =
    process.env.MONSTERS_SHEET_ID || process.env.SHEET_CSV_URL || "";
  let range = process.env.SHEET_RANGE || "A:I";
  let outPath = path.resolve("sql/monsters.csv");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (
      (arg === "--sheet" || arg === "-s" || arg === "--url" || arg === "-u") &&
      argv[i + 1]
    ) {
      sheetUrlOrId = argv[++i];
    } else if ((arg === "--range" || arg === "-r") && argv[i + 1]) {
      range = argv[++i];
    } else if ((arg === "--out" || arg === "-o") && argv[i + 1]) {
      outPath = path.resolve(argv[++i]);
    }
  }

  return { sheetUrlOrId, range, outPath };
}

function extractSpreadsheetId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(
      "MONSTERS_SHEET_ID（または SHEET_CSV_URL / --sheet）が指定されていません。",
    );
  }
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function parseServiceAccountCredentials(rawJson: string): ServiceAccountKey {
  const parsed = JSON.parse(rawJson) as Partial<ServiceAccountKey>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_JSON に client_email または private_key が含まれていません。",
    );
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key,
    token_uri: parsed.token_uri || "https://oauth2.googleapis.com/token",
  };
}

async function getAccessToken(creds: ServiceAccountKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: creds.token_uri,
      iat: now,
      exp: now + 3600,
    }),
  );

  const unsignedJwt = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const res = await fetch(creds.token_uri!, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Google アクセストークンの取得に失敗しました: HTTP ${res.status} ${res.statusText} (${errText})`,
    );
  }

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error(
      "Google アクセストークンの応答に access_token がありません。",
    );
  }
  return data.access_token;
}

function escapeCsvField(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowsToCsv(rows: unknown[][]): string {
  return `${rows.map((row) => row.map(escapeCsvField).join(",")).join("\n")}\n`;
}

async function fetchSheetValues(
  spreadsheetId: string,
  range: string,
): Promise<unknown[][]> {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_JSON 環境変数が設定されていません。",
    );
  }

  const creds = parseServiceAccountCredentials(rawJson);
  const accessToken = await getAccessToken(creds);

  const encodedRange = encodeURIComponent(range);
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodedRange}`;

  const res = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Google Sheets API からの取得に失敗しました: HTTP ${res.status} ${res.statusText} (${errText})`,
    );
  }

  const data = (await res.json()) as { values?: unknown[][] };
  return data.values ?? [];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const spreadsheetId = extractSpreadsheetId(opts.sheetUrlOrId);
  const values = await fetchSheetValues(spreadsheetId, opts.range);

  if (values.length === 0) {
    throw new Error(
      "スプレッドシートからデータを取得できませんでした（空のシートまたは範囲指定を確認してください）。",
    );
  }

  const csvText = rowsToCsv(values);
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, csvText, "utf8");
  console.info(`CSV を保存しました: ${opts.outPath} (${values.length} 行)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
