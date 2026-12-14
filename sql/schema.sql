CREATE TABLE IF NOT EXISTS monsters (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sub_label TEXT NOT NULL DEFAULT '',
  base_hp INTEGER NOT NULL,
  base_atk INTEGER NOT NULL,
  base_spd REAL NOT NULL,
  battle_type TEXT NOT NULL DEFAULT '',
  max_lv INTEGER NOT NULL DEFAULT 0,
  shot_skill TEXT NOT NULL DEFAULT '',
  assist_skill TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_monsters_name ON monsters(name);
CREATE INDEX IF NOT EXISTS idx_monsters_battle_type ON monsters(battle_type);
CREATE INDEX IF NOT EXISTS idx_monsters_shot_skill ON monsters(shot_skill);
CREATE INDEX IF NOT EXISTS idx_monsters_assist_skill ON monsters(assist_skill);

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shares_expires_at
  ON shares (expires_at);

CREATE INDEX IF NOT EXISTS idx_shares_tool_expires_at
  ON shares (tool, expires_at);
