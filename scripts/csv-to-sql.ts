import fs from "node:fs";
import path from "node:path";

interface MonsterCsvRow {
  lineNumber: number;
  id: number;
  name: string;
  subLabel: string;
  baseHp: number;
  baseAtk: number;
  baseSpd: number;
  battleType: string;
  maxLv: number;
  shotSkill: string;
  assistSkill: string;
  updatedAt: string;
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
  skipped: string[];
} {
  const raw = fs.readFileSync(csvPath, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/);
  const rows: MonsterCsvRow[] = [];
  const skipped: string[] = [];
  const seenIds = new Map<number, number>();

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

    if (cols.length < 11) {
      skipped.push(
        `${lineNumber}行目: 列数が不足しているためスキップしました（11列必要: id,name,sub_label,base_hp,base_atk,base_spd,battle_type,max_lv,shot_skill,assist_skill,updated_at）`,
      );
      continue;
    }

    const [
      idRaw,
      name,
      subLabel,
      hpRaw,
      atkRaw,
      spdRaw,
      battleType,
      maxLvRaw,
      shotSkill,
      assistSkill,
      updatedAt,
    ] = cols;

    if (!idRaw) {
      skipped.push(`${lineNumber}行目: id が空のためスキップしました`);
      continue;
    }

    const idCleaned = idRaw.replace(/,/g, "");
    const id = Number(idCleaned);
    if (!/^\d+$/.test(idCleaned) || !Number.isSafeInteger(id) || id <= 0) {
      skipped.push(
        `${lineNumber}行目: id "${idRaw}" が正の整数でないためスキップしました`,
      );
      continue;
    }

    if (!name) {
      skipped.push(
        `${lineNumber}行目 (id=${id}): name が空のためスキップしました`,
      );
      continue;
    }
    if (!hpRaw || !atkRaw || !spdRaw) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): ステータスが空のためスキップしました`,
      );
      continue;
    }
    if (!maxLvRaw) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): max_lv が空のためスキップしました`,
      );
      continue;
    }

    if (seenIds.has(id)) {
      skipped.push(
        `${lineNumber}行目: id ${id} が ${seenIds.get(id)}行目と重複しているためスキップしました`,
      );
      continue;
    }

    const hpCleaned = hpRaw.replace(/,/g, "");
    const atkCleaned = atkRaw.replace(/,/g, "");
    const spdCleaned = spdRaw.replace(/,/g, "");
    const maxLvCleaned = maxLvRaw.replace(/,/g, "");

    const baseHp = Number(hpCleaned);
    const baseAtk = Number(atkCleaned);
    const baseSpd = Number(spdCleaned);
    const maxLv = Number(maxLvCleaned);

    if (!/^-?\d+$/.test(hpCleaned) || !Number.isSafeInteger(baseHp)) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): base_hp "${hpRaw}" が整数でないためスキップしました`,
      );
      continue;
    }
    if (!/^-?\d+$/.test(atkCleaned) || !Number.isSafeInteger(baseAtk)) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): base_atk "${atkRaw}" が整数でないためスキップしました`,
      );
      continue;
    }
    if (!/^-?\d+(?:\.\d+)?$/.test(spdCleaned) || !Number.isFinite(baseSpd)) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): base_spd "${spdRaw}" が数値でないためスキップしました`,
      );
      continue;
    }
    if (!/^-?\d+$/.test(maxLvCleaned) || !Number.isSafeInteger(maxLv)) {
      skipped.push(
        `${lineNumber}行目 (id=${id}, name=${name}): max_lv "${maxLvRaw}" が整数でないためスキップしました`,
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
      battleType,
      maxLv,
      shotSkill,
      assistSkill,
      updatedAt,
    });
  }

  return { rows, skipped };
}

function buildSql(rows: MonsterCsvRow[]): string {
  const lines: string[] = [
    "-- Generated from CSV by scripts/csv-to-sql.ts",
    "",
  ];

  for (const row of rows) {
    lines.push(
      `INSERT OR REPLACE INTO monsters (id, name, sub_label, base_hp, base_atk, base_spd, battle_type, max_lv, shot_skill, assist_skill, updated_at) VALUES (${row.id}, '${sqlEscape(row.name)}', '${sqlEscape(row.subLabel)}', ${row.baseHp}, ${row.baseAtk}, ${row.baseSpd}, '${sqlEscape(row.battleType)}', ${row.maxLv}, '${sqlEscape(row.shotSkill)}', '${sqlEscape(row.assistSkill)}', '${sqlEscape(row.updatedAt)}');`,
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

  const { rows, skipped } = parseCsvFile(inputPath);
  if (skipped.length > 0) {
    console.warn("以下の行はスキップされました:");
    for (const msg of skipped) {
      console.warn(`  - ${msg}`);
    }
  }

  const sql = buildSql(rows);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, sql, "utf8");
  console.info(
    `SQL を生成しました: ${outputPath} (${rows.length} 件反映, ${skipped.length} 件スキップ)`,
  );
}

main();
