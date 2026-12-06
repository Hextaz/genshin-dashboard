import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, '../data');

if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true });
}

const dbPath = join(dataDir, 'genshin.db');
const db = new DatabaseSync(dbPath);

// Configuration sobre en mémoire (< 2 Mo de cache SQLite)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA cache_size = -2000;
  PRAGMA foreign_keys = ON;
`);

// Initialisation des tables
db.exec(`
  CREATE TABLE IF NOT EXISTS catalog_items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,       -- 'character', 'weapon', 'reliquary'
    name TEXT NOT NULL,
    element TEXT,                 -- 'Pyro', 'Hydro', 'Cryo', etc.
    rarity INTEGER NOT NULL,      -- 1 à 5
    weapon_type TEXT,             -- 'WEAPON_SWORD_ONE_HAND', etc.
    icon TEXT NOT NULL,
    data_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_catalog_category ON catalog_items(category);

  CREATE TABLE IF NOT EXISTS character_loadouts (
    id TEXT PRIMARY KEY,
    character_id INTEGER NOT NULL,
    character_name TEXT NOT NULL,
    name TEXT NOT NULL,
    weapon_id INTEGER,
    weapon_refinement INTEGER DEFAULT 1,
    artifact_set_1_id INTEGER,
    artifact_set_2_id INTEGER,
    main_stats TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_loadouts_char ON character_loadouts(character_id);

  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    slot1_character_id INTEGER,
    slot1_loadout_id TEXT,
    slot2_character_id INTEGER,
    slot2_loadout_id TEXT,
    slot3_character_id INTEGER,
    slot3_loadout_id TEXT,
    slot4_character_id INTEGER,
    slot4_loadout_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS upgrade_planner (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,       -- 'character', 'weapon'
    character_id INTEGER,
    weapon_id INTEGER,
    name TEXT NOT NULL,
    icon TEXT,
    tier TEXT DEFAULT 'S',           -- 'S', 'A', 'B'
    current_level INTEGER DEFAULT 1,
    target_level INTEGER DEFAULT 90,
    talent_normal_current INTEGER DEFAULT 1,
    talent_normal_target INTEGER DEFAULT 1,
    talent_skill_current INTEGER DEFAULT 1,
    talent_skill_target INTEGER DEFAULT 1,
    talent_burst_current INTEGER DEFAULT 1,
    talent_burst_target INTEGER DEFAULT 1,
    weapon_target_level INTEGER DEFAULT 90,
    artifact_action TEXT DEFAULT 'none', -- 'none', 'set_change', 'upgrade_levels', 'substat_farm', 'completed'
    artifact_notes TEXT,
    is_level_done INTEGER DEFAULT 0,
    is_talents_done INTEGER DEFAULT 0,
    is_weapon_done INTEGER DEFAULT 0,
    is_artifacts_done INTEGER DEFAULT 0,
    is_completed INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_planner_tier ON upgrade_planner(tier, sort_order);

  CREATE TABLE IF NOT EXISTS endgame_setups (
    id TEXT PRIMARY KEY,             -- 'abyss_current', 'carnage_current'
    mode TEXT NOT NULL,              -- 'abyss', 'carnage'
    data_json TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS wish_roadmap (
    id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL,         -- 'character', 'weapon', 'constellation'
    item_id INTEGER,
    name TEXT NOT NULL,
    icon TEXT,
    constellation_level INTEGER,
    priority_order INTEGER NOT NULL,
    priority_tier TEXT DEFAULT 'S',  -- 'S', 'A', 'B'
    status TEXT DEFAULT 'active',    -- 'active', 'obtained', 'skipped'
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_wish_order ON wish_roadmap(priority_order);

  CREATE TABLE IF NOT EXISTS character_ownership (
    character_id INTEGER PRIMARY KEY,
    is_owned INTEGER DEFAULT 0,
    constellation INTEGER DEFAULT 0,
    notes TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS app_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- Cache compact des coûts d'élévation/aptitudes (extraits des fiches Yatta, ~2 Ko par entrée)
  CREATE TABLE IF NOT EXISTS material_costs (
    kind TEXT NOT NULL,              -- 'character', 'weapon'
    yatta_id TEXT NOT NULL,          -- '10000089', '10000005-pyro', '11514'
    data_json TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (kind, yatta_id)
  );

  -- Stock de matériaux possédés (partagé entre tous les objectifs)
  CREATE TABLE IF NOT EXISTS material_inventory (
    material_id INTEGER PRIMARY KEY,
    owned INTEGER NOT NULL DEFAULT 0 CHECK (owned >= 0),
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS character_signatures (
    character_id INTEGER PRIMARY KEY,
    weapon_id INTEGER NOT NULL,
    source TEXT DEFAULT 'seed', -- 'seed', 'auto_detected', 'manual'
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Migrations sécurisées pour bases existantes (inspection sans try/catch aveugles)
function addColumnIfNotExists(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = columns.some(col => col.name === column);
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

addColumnIfNotExists('wish_roadmap', 'priority_tier', "TEXT DEFAULT 'S'");
addColumnIfNotExists('upgrade_planner', 'talent_normal_current', "INTEGER DEFAULT 1");
addColumnIfNotExists('upgrade_planner', 'talent_skill_current', "INTEGER DEFAULT 1");
addColumnIfNotExists('upgrade_planner', 'talent_burst_current', "INTEGER DEFAULT 1");
addColumnIfNotExists('character_loadouts', 'element', 'TEXT');
addColumnIfNotExists('teams', 'dps', 'TEXT');
addColumnIfNotExists('teams', 'notes', 'TEXT');

export default db;
