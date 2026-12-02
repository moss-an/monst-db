DROP TABLE IF EXISTS monsters;

CREATE TABLE monsters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sub_label TEXT NOT NULL DEFAULT '',
  base_hp INTEGER NOT NULL,
  base_atk INTEGER NOT NULL,
  base_spd REAL NOT NULL
);

CREATE INDEX idx_monsters_name ON monsters(name);
