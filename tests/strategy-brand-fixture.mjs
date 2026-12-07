import { DatabaseSync } from 'node:sqlite';

export function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT, brand_json TEXT, brand_concept_json TEXT DEFAULT '{}');
    INSERT INTO projects(id, name, brand_json, brand_concept_json) VALUES
      ('p', 'Atölye Hanem', '{"description":"Eski açıklama","audience":"Ebeveynler"}', '{}'),
      ('other', 'Diğer', '{}', '{}');
    CREATE TABLE project_brand_strategies (
      project_id TEXT PRIMARY KEY REFERENCES projects(id),
      brand_name TEXT DEFAULT '',
      brand_description TEXT DEFAULT '',
      social_channels_json TEXT DEFAULT '[]',
      competitors_json TEXT DEFAULT '[]',
      brand_identity_json TEXT DEFAULT '{}',
      competitor_analysis_json TEXT DEFAULT '{}',
      audience_voc_json TEXT DEFAULT '{}',
      growth_strategy_json TEXT DEFAULT '{}',
      generation_status TEXT DEFAULT 'idle',
      current_run_id TEXT DEFAULT '',
      engine_type TEXT DEFAULT '',
      skills_used_json TEXT DEFAULT '[]',
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE project_strategy_ideas (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      column_type TEXT NOT NULL,
      title TEXT NOT NULL,
      hook TEXT,
      description TEXT,
      structure_json TEXT,
      target_channel TEXT,
      idea_type TEXT,
      skill_source TEXT,
      status TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    INSERT INTO project_brand_strategies(project_id, brand_name, brand_description, social_channels_json, competitors_json)
      VALUES ('p', 'Atölye Hanem', 'Eski açıklama', '["Instagram","TikTok","YouTube"]', '["@elle_girilen"]');
    INSERT INTO project_strategy_ideas(id, project_id, column_type, title, status, created_at, updated_at)
      VALUES ('keep', 'p', 'vertical_video', 'Korunacak fikir', 'hidden', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  `);
  return db;
}
