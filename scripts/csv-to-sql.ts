import fs from "node:fs";
import path from "node:path";

interface MonsterCsvRow {
  lineNumber: number;
  id: string;
  name: string;
  subLabel: string;
  baseHp: number;
  baseAtk: number;
  baseSpd: number;
}

function sqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }

  fields.push(current);
  return fields.map((f) => f.trim());
}

function parseCsvFile(csvPath: string): {
  rows: MonsterCsvRow[];
  errors: string[];
} {
  const raw = fs.readFileSync(csvPath, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/);
  const rows: MonsterCsvRow[] = [];
  const errors: string[] = [];
  const seenIds = new Map<string, number>();

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const trimmed = lines[idx].trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const cols = parseCsvLine(lines[idx]);
    // ヘッダー行がそのまま入っている場合はスキップ
    if (cols[0]?.toLowerCase() === "id" && cols[1]?.toLowerCase() === "name") {
      continue;
    }

    if (cols.length < 6) {
      errors.push(
        `${lineNumber}行目: 列数が不足しています（6列必要: id,name,sub_label,base_hp,base_atk,base_spd）`,
      );
      continue;
    }

    const [id, name, subLabel, hpRaw, atkRaw, spdRaw] = cols;

    if (!id) {
      errors.push(`${lineNumber}行目: id が空です`);
      continue;
    }
    if (!name) {
      errors.push(`${lineNumber}行目: name が空です`);
      continue;
    }

    if (seenIds.has(id)) {
      errors.push(
        `${lineNumber}行目: id "${id}" が ${seenIds.get(id)}行目と重複しています`,
      );
      continue;
    }

    const hpCleaned = hpRaw.replace(/,/g, "");
    const atkCleaned = atkRaw.replace(/,/g, "");
    const spdCleaned = spdRaw.replace(/,/g, "");

    const baseHp = Number(hpCleaned);
    const baseAtk = Number(atkCleaned);
    const baseSpd = Number(spdCleaned);

    if (!/^-?\d+$/.test(hpCleaned) || !Number.isSafeInteger(baseHp)) {
      errors.push(`${lineNumber}行目: base_hp "${hpRaw}" は整数として不正です`);
      continue;
    }
    if (!/^-?\d+$/.test(atkCleaned) || !Number.isSafeInteger(baseAtk)) {
      errors.push(
        `${lineNumber}行目: base_atk "${atkRaw}" は整数として不正です`,
      );
      continue;
    }
    if (!/^-?\d+(?:\.\d+)?$/.test(spdCleaned) || !Number.isFinite(baseSpd)) {
      errors.push(
        `${lineNumber}行目: base_spd "${spdRaw}" は数値として不正です`,
      );
      continue;
    }

    seenIds.set(id, lineNumber);
    rows.push({
      lineNumber,
      id,
      name,
      subLabel,
      baseHp,
      baseAtk,
      baseSpd,
    });
  }

  return { rows, errors };
}

function buildSql(rows: MonsterCsvRow[]): string {
  const lines: string[] = [
    "-- Generated from CSV by scripts/csv-to-sql.ts",
    "",
  ];

  for (const row of rows) {
    lines.push(
      `INSERT OR REPLACE INTO monsters (id, name, sub_label, base_hp, base_atk, base_spd) VALUES ('${sqlEscape(row.id)}', '${sqlEscape(row.name)}', '${sqlEscape(row.subLabel)}', ${row.baseHp}, ${row.baseAtk}, ${row.baseSpd});`,
    );
  }

  return `${lines.join("\n")}\n`;
}

function parseArgs(argv: string[]) {
  let inputPath = path.resolve("sql/monsters.csv");
  let outputPath = path.resolve("sql/from-csv.sql");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--in" || arg === "-i") && argv[i + 1]) {
      inputPath = path.resolve(argv[++i]);
    } else if ((arg === "--out" || arg === "-o") && argv[i + 1]) {
      outputPath = path.resolve(argv[++i]);
    }
  }

  return { inputPath, outputPath };
}

function main() {
  const { inputPath, outputPath } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(inputPath)) {
    console.error(`入力 CSV が見つかりません: ${inputPath}`);
    process.exitCode = 1;
    return;
  }

  const { rows, errors } = parseCsvFile(inputPath);
  if (errors.length > 0) {
    console.error("CSV の検証エラーが見つかりました:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  const sql = buildSql(rows);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, sql, "utf8");
  console.info(`SQL を生成しました: ${outputPath} (${rows.length} 件)`);
}

main();
