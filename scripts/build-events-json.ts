import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export type EventCategory =
  | "quest"
  | "campaign"
  | "gacha"
  | "character"
  | "other";

export interface CalendarEvent {
  id: string;
  title: string;
  category: EventCategory;
  start_at: string;
  end_at: string;
  source_url: string;
  note: string;
}

export interface CalendarExportJson {
  generated_at: string;
  timezone: string;
  events: CalendarEvent[];
}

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

const VALID_CATEGORIES = new Set<EventCategory>([
  "quest",
  "campaign",
  "gacha",
  "character",
  "other",
]);

function parseArgs(argv: string[]): CliOptions {
  let sheetUrlOrId = process.env.EVENTS_SHEET_ID || "";
  let range = process.env.EVENTS_SHEET_RANGE || "events!A:H";
  let outPath = path.resolve("tmp/events.json");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--sheet" || arg === "-s") && argv[i + 1]) {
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
    throw new Error("EVENTS_SHEET_ID（または --sheet）が指定されていません。");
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

function isEnabledValue(raw: unknown): boolean {
  if (typeof raw === "boolean") return raw;
  const str = String(raw ?? "")
    .trim()
    .toLowerCase();
  return str === "true" || str === "1" || str === "yes" || str === "y";
}

function normalizeCategory(raw: unknown): EventCategory {
  const lower = String(raw ?? "")
    .trim()
    .toLowerCase() as EventCategory;
  return VALID_CATEGORIES.has(lower) ? lower : "other";
}

function normalizeIsoDate(raw: unknown): string {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

export function rowsToCalendarJson(rows: unknown[][]): CalendarExportJson {
  if (rows.length === 0) {
    throw new Error("events シートが空です。");
  }

  const headers = rows[0].map((h) =>
    String(h ?? "")
      .trim()
      .toLowerCase(),
  );
  const colIndex = (name: string, fallback: number): number => {
    const idx = headers.indexOf(name);
    return idx >= 0 ? idx : fallback;
  };

  const idIdx = colIndex("id", 0);
  const titleIdx = colIndex("title", 1);
  const categoryIdx = colIndex("category", 2);
  const startAtIdx = colIndex("start_at", 3);
  const endAtIdx = colIndex("end_at", 4);
  const sourceUrlIdx = colIndex("source_url", 5);
  const enabledIdx = colIndex("enabled", 6);
  const noteIdx = colIndex("note", 7);

  const events: CalendarEvent[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;

    const enabled = isEnabledValue(row[enabledIdx]);
    if (!enabled) continue;

    const title = String(row[titleIdx] ?? "").trim();
    const startAt = normalizeIsoDate(row[startAtIdx]);
    const endAt = normalizeIsoDate(row[endAtIdx] || row[startAtIdx]);
    const sourceUrl = String(row[sourceUrlIdx] ?? "").trim();
    const rawId = String(row[idIdx] ?? "").trim();
    const note = String(row[noteIdx] ?? "").trim();

    if (!title || !startAt) {
      throw new Error(
        `行 ${i + 1} の必須項目（title または start_at）が不足しています。`,
      );
    }

    const id =
      rawId ||
      crypto
        .createHash("sha1")
        .update(`${title}|${startAt}|${sourceUrl}`)
        .digest("hex")
        .slice(0, 12);

    events.push({
      id,
      title,
      category: normalizeCategory(row[categoryIdx]),
      start_at: startAt,
      end_at: endAt || startAt,
      source_url: sourceUrl,
      note,
    });
  }

  events.sort((a, b) => {
    const aMs = Date.parse(a.start_at) || 0;
    const bMs = Date.parse(b.start_at) || 0;
    return aMs - bMs;
  });

  return {
    generated_at: new Date().toISOString(),
    timezone: "Asia/Tokyo",
    events,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const spreadsheetId = extractSpreadsheetId(opts.sheetUrlOrId);
  const values = await fetchSheetValues(spreadsheetId, opts.range);
  const calendarJson = rowsToCalendarJson(values);

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(
    opts.outPath,
    `${JSON.stringify(calendarJson, null, 2)}\n`,
    "utf8",
  );
  console.info(
    `イベントJSONを出力しました: ${opts.outPath} (${calendarJson.events.length} 件)`,
  );
}

const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("build-events-json.ts");

if (isDirectExecution) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
