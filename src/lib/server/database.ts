import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { migrateGrowth } from "./platform-growth-store";
import { migrateAssistantAccess } from "./asistan-access";
import { migrateAssistantStore } from "./asistan-store";
import { migrateBrandBriefs } from "./strategy-brand-store";
import { migrateBrandDescriptions } from "./brand-description-store";
import { dedupeLegacyDriveAccounts } from "@/lib/stock-drive-architecture";

const dataDir = path.join(process.cwd(), ".data");
fs.mkdirSync(dataDir, { recursive: true });

const globalDatabase = globalThis as typeof globalThis & { __yoneticiDb?: DatabaseSync };

function runMigrations(database: DatabaseSync) {
  const projectColumns = database.prepare("PRAGMA table_info(projects)").all() as unknown as { name: string }[];
  if (projectColumns.length && !projectColumns.some((column) => column.name === "brand_concept_json")) {
    database.exec("ALTER TABLE projects ADD COLUMN brand_concept_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (projectColumns.length && !projectColumns.some((column) => column.name === "brand_visuals_json")) {
    database.exec("ALTER TABLE projects ADD COLUMN brand_visuals_json TEXT NOT NULL DEFAULT '{}'");
  }
  const providerColumns = database.prepare("PRAGMA table_info(ai_provider_configs)").all() as unknown as { name: string }[];
  if (providerColumns.length && !providerColumns.some((column) => column.name === "vision_model")) database.exec("ALTER TABLE ai_provider_configs ADD COLUMN vision_model TEXT NOT NULL DEFAULT ''");
  if (providerColumns.length && !providerColumns.some((column) => column.name === "edit_model")) database.exec("ALTER TABLE ai_provider_configs ADD COLUMN edit_model TEXT NOT NULL DEFAULT ''");
  const jobColumns = database.prepare("PRAGMA table_info(generation_jobs)").all() as unknown as { name: string }[];
  if (jobColumns.length && !jobColumns.some((column) => column.name === "progress_json")) database.exec("ALTER TABLE generation_jobs ADD COLUMN progress_json TEXT NOT NULL DEFAULT '{}'");
  const postColumns = database.prepare("PRAGMA table_info(content_posts)").all() as unknown as { name: string }[];
  if (postColumns.length && !postColumns.some((column) => column.name === "media_package_id")) database.exec("ALTER TABLE content_posts ADD COLUMN media_package_id TEXT");
  if (postColumns.length && !postColumns.some((column) => column.name === "media_json")) database.exec("ALTER TABLE content_posts ADD COLUMN media_json TEXT NOT NULL DEFAULT '[]'");
  if (postColumns.length && !postColumns.some((column) => column.name === "is_ai_generated")) database.exec("ALTER TABLE content_posts ADD COLUMN is_ai_generated INTEGER NOT NULL DEFAULT 1");
  if (postColumns.length && !postColumns.some((column) => column.name === "related_post_id")) database.exec("ALTER TABLE content_posts ADD COLUMN related_post_id TEXT");
  if (postColumns.length && !postColumns.some((column) => column.name === "related_video_url")) database.exec("ALTER TABLE content_posts ADD COLUMN related_video_url TEXT");
  if (postColumns.length && !postColumns.some((column) => column.name === "source_media_url")) database.exec("ALTER TABLE content_posts ADD COLUMN source_media_url TEXT NOT NULL DEFAULT ''");
  const strategyIdeaColumns = database.prepare("PRAGMA table_info(project_strategy_ideas)").all() as unknown as { name: string }[];
  if (strategyIdeaColumns.length && !strategyIdeaColumns.some((column) => column.name === "idea_type")) {
    try {
      database.exec("ALTER TABLE project_strategy_ideas ADD COLUMN idea_type TEXT NOT NULL DEFAULT ''");
    } catch {}
  }
  const hashtagSetColumns = database.prepare("PRAGMA table_info(project_hashtag_sets)").all() as unknown as { name: string }[];
  if (hashtagSetColumns.length && !hashtagSetColumns.some((column) => column.name === "category")) {
    try {
      database.exec("ALTER TABLE project_hashtag_sets ADD COLUMN category TEXT NOT NULL DEFAULT 'topic'");
    } catch {}
  }
  if (hashtagSetColumns.length && !hashtagSetColumns.some((column) => column.name === "rotation_count")) {
    try {
      database.exec("ALTER TABLE project_hashtag_sets ADD COLUMN rotation_count INTEGER NOT NULL DEFAULT 0");
    } catch {}
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS post_schedule_operations (
      project_id TEXT NOT NULL, request_id TEXT NOT NULL, source_id TEXT NOT NULL, target_id TEXT NOT NULL,
      action TEXT NOT NULL, version TEXT NOT NULL, scheduled_at TEXT, remote_id TEXT,
      phase TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(project_id, request_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_post_schedule ON post_schedule_operations(project_id,source_id)
      WHERE phase IN ('writing','pending');
    CREATE INDEX IF NOT EXISTS repeated_post ON post_schedule_operations(project_id,target_id,action);
    CREATE TABLE IF NOT EXISTS content_ideas (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_prompt TEXT NOT NULL,
      title TEXT NOT NULL,
      concept TEXT NOT NULL,
      visual_direction TEXT NOT NULL,
      suggested_prompt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'suggested',
      created_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_content_ideas_project_created ON content_ideas(project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS music_oauth_sessions (
      state TEXT PRIMARY KEY,
      binding TEXT NOT NULL,
      provider TEXT NOT NULL,
      encrypted_payload TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS integration_configs (
      service TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      base_url TEXT NOT NULL DEFAULT '',
      encrypted_api_key TEXT,
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_social_accounts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      service TEXT NOT NULL DEFAULT 'openpost',
      integration_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      identifier TEXT NOT NULL DEFAULT '',
      profile TEXT NOT NULL DEFAULT '',
      picture TEXT NOT NULL DEFAULT '',
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, integration_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_social_accounts_project ON project_social_accounts(project_id);
    CREATE TABLE IF NOT EXISTS project_hashtag_sets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      name TEXT NOT NULL,
      hashtags_json TEXT NOT NULL DEFAULT '[]',
      category TEXT NOT NULL DEFAULT 'topic',
      rotation_count INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, platform, name)
    );
    CREATE INDEX IF NOT EXISTS idx_hashtag_sets_project_platform ON project_hashtag_sets(project_id, platform);
    CREATE TABLE IF NOT EXISTS google_vids_accounts (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      authuser_index INTEGER NOT NULL DEFAULT 0,
      profile_directory TEXT NOT NULL DEFAULT 'Default',
      display_name TEXT NOT NULL DEFAULT '',
      quota_status TEXT NOT NULL DEFAULT 'available',
      quota_exhausted_at TEXT,
      cooldown_until TEXT,
      total_videos_rendered INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS canva_accounts (
      id TEXT PRIMARY KEY,
      email TEXT,
      display_name TEXT NOT NULL DEFAULT '',
      token_json TEXT NOT NULL DEFAULT '{}',
      quota_status TEXT NOT NULL DEFAULT 'available',
      quota_exhausted_at TEXT,
      daily_exports_count INTEGER NOT NULL DEFAULT 0,
      total_exports_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      last_error TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_canva_accounts_status ON canva_accounts(is_active, quota_status);
    CREATE TABLE IF NOT EXISTS canva_oauth_sessions (
      state TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      return_to TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_canva_oauth_sessions_expiry ON canva_oauth_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS content_posts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      local_path TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      hashtags TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      schedule_type TEXT NOT NULL DEFAULT 'now',
      scheduled_at TEXT,
      integration_id TEXT NOT NULL DEFAULT '',
      post_type TEXT NOT NULL DEFAULT 'post',
      postiz_post_id TEXT,
      postiz_media_id TEXT,
      media_package_id TEXT,
      media_json TEXT NOT NULL DEFAULT '[]',
      is_ai_generated INTEGER NOT NULL DEFAULT 1,
      related_post_id TEXT,
      related_video_url TEXT,
      release_url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_content_posts_project_created ON content_posts(project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS stock_videos (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      drive_file_id TEXT NOT NULL,
      name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL DEFAULT 'video/mp4',
      thumbnail_url TEXT,
      duration_seconds REAL DEFAULT 0,
      width INTEGER DEFAULT 0,
      height INTEGER DEFAULT 0,
      local_path TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, drive_file_id)
    );
    CREATE INDEX IF NOT EXISTS idx_stock_videos_project_created ON stock_videos(project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS stock_drive_configs (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL DEFAULT '',
      folder_id TEXT NOT NULL DEFAULT '',
      folder_name TEXT NOT NULL DEFAULT '',
      root_folder_id TEXT NOT NULL DEFAULT '',
      root_folder_name TEXT NOT NULL DEFAULT '',
      include_subfolders INTEGER NOT NULL DEFAULT 1,
      last_synced_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'idle',
      error_message TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drive_accounts (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      photo_link TEXT NOT NULL DEFAULT '',
      encrypted_token_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      scopes_json TEXT NOT NULL DEFAULT '[]',
      token_expires_at TEXT,
      last_validated_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drive_accounts_email
      ON drive_accounts(email) WHERE email <> '';
    CREATE TABLE IF NOT EXISTS google_oauth_sessions (
      state TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL DEFAULT '',
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      return_to TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_google_oauth_sessions_expiry ON google_oauth_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS project_drive_accounts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      photo_link TEXT NOT NULL DEFAULT '',
      encrypted_token_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_drive_accounts_project ON project_drive_accounts(project_id, is_active);
    CREATE TABLE IF NOT EXISTS stock_project_settings (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      frame_style TEXT NOT NULL DEFAULT 'blur_padding',
      headline_color TEXT NOT NULL DEFAULT '#ffffff',
      subtitle_color TEXT NOT NULL DEFAULT '#cbd5e1',
      headline_font_size INTEGER NOT NULL DEFAULT 34,
      subtitle_font_size INTEGER NOT NULL DEFAULT 20,
      headline_bg_color TEXT NOT NULL DEFAULT 'rgba(10, 12, 20, 0.82)',
      logo_position TEXT NOT NULL DEFAULT 'top_right',
      logo_size INTEGER NOT NULL DEFAULT 130,
      show_brand_name INTEGER NOT NULL DEFAULT 0,
      brand_name_text TEXT NOT NULL DEFAULT '',
      brand_name_layout TEXT NOT NULL DEFAULT 'row',
      brand_name_color TEXT NOT NULL DEFAULT '#ffffff',
      selected_overlay_id TEXT NOT NULL DEFAULT '',
      music_track TEXT NOT NULL DEFAULT '/audio/ambient_track.mp3',
      original_volume REAL NOT NULL DEFAULT 1.0,
      music_volume REAL NOT NULL DEFAULT 0.4,
      selected_outro_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_outro_videos (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      video_url TEXT NOT NULL,
      local_path TEXT NOT NULL DEFAULT '',
      duration_seconds REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_outros_project ON project_outro_videos(project_id);
    CREATE TABLE IF NOT EXISTS project_frame_overlays (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      image_url TEXT NOT NULL,
      local_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_overlays_project ON project_frame_overlays(project_id);
    CREATE TABLE IF NOT EXISTS media_packages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      generation_job_id TEXT NOT NULL REFERENCES generation_jobs(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      package_type TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      cover_asset_id TEXT NOT NULL DEFAULT '',
      item_count INTEGER NOT NULL DEFAULT 0,
      canva_design_id TEXT NOT NULL DEFAULT '',
      canva_edit_url TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      video_asset_id TEXT,
      video_url TEXT,
      video_duration INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_packages_project_created ON media_packages(project_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_media_packages_generation_job ON media_packages(generation_job_id);
    CREATE TABLE IF NOT EXISTS media_package_items (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES media_packages(id) ON DELETE CASCADE,
      asset_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/png',
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE(package_id, position)
    );
    CREATE INDEX IF NOT EXISTS idx_media_package_items_package_position ON media_package_items(package_id, position ASC);
    CREATE TABLE IF NOT EXISTS project_rss_sources (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'genel',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(project_id, url)
    );
    CREATE INDEX IF NOT EXISTS idx_project_rss_sources_project ON project_rss_sources(project_id);
  `);
}

export function getDatabase() {
  if (globalDatabase.__yoneticiDb) {
    runMigrations(globalDatabase.__yoneticiDb);
    return globalDatabase.__yoneticiDb;
  }
  const database = new DatabaseSync(path.join(dataDir, "yonetici.sqlite"));
  database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  database.exec(`
    CREATE TABLE IF NOT EXISTS ai_provider_configs (
      provider TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      base_url TEXT NOT NULL DEFAULT '',
      encrypted_api_key TEXT,
      text_model TEXT NOT NULL DEFAULT '',
      image_model TEXT NOT NULL DEFAULT '',
      vision_model TEXT NOT NULL DEFAULT '',
      edit_model TEXT NOT NULL DEFAULT '',
      priority INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      brand_json TEXT NOT NULL,
      brand_concept_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS generation_jobs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      prompt TEXT NOT NULL,
      request_json TEXT NOT NULL DEFAULT '{}',
      response_json TEXT NOT NULL DEFAULT '{}',
      progress_json TEXT NOT NULL DEFAULT '{}',
      error TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_generation_jobs_project_created ON generation_jobs(project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS content_ideas (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_prompt TEXT NOT NULL,
      title TEXT NOT NULL,
      concept TEXT NOT NULL,
      visual_direction TEXT NOT NULL,
      suggested_prompt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'suggested',
      created_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_content_ideas_project_created ON content_ideas(project_id, created_at DESC);
  `);
  // Dynamic migrations for stock_drive_configs
  try {
    database.exec("ALTER TABLE stock_drive_configs ADD COLUMN account_id TEXT NOT NULL DEFAULT '';");
  } catch {}
  try {
    database.exec("ALTER TABLE stock_drive_configs ADD COLUMN root_folder_id TEXT NOT NULL DEFAULT '';");
  } catch {}
  try {
    database.exec("ALTER TABLE stock_drive_configs ADD COLUMN root_folder_name TEXT NOT NULL DEFAULT '';");
  } catch {}
  try {
    database.exec("ALTER TABLE stock_drive_configs ADD COLUMN include_subfolders INTEGER NOT NULL DEFAULT 1;");
  } catch {}
  database.exec(`
    CREATE TABLE IF NOT EXISTS drive_accounts (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      photo_link TEXT NOT NULL DEFAULT '',
      encrypted_token_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      scopes_json TEXT NOT NULL DEFAULT '[]',
      token_expires_at TEXT,
      last_validated_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drive_accounts_email
      ON drive_accounts(email) WHERE email <> '';
    CREATE TABLE IF NOT EXISTS google_oauth_sessions (
      state TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL DEFAULT '',
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      return_to TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_google_oauth_sessions_expiry ON google_oauth_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS project_drive_accounts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      photo_link TEXT NOT NULL DEFAULT '',
      encrypted_token_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_drive_accounts_project ON project_drive_accounts(project_id, is_active);
  `);
  runMigrations(database);
  const driveAccountColumns = database.prepare("PRAGMA table_info(drive_accounts)").all() as unknown as { name: string }[];
  if (driveAccountColumns.length && !driveAccountColumns.some((column) => column.name === "status")) database.exec("ALTER TABLE drive_accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
  if (driveAccountColumns.length && !driveAccountColumns.some((column) => column.name === "scopes_json")) database.exec("ALTER TABLE drive_accounts ADD COLUMN scopes_json TEXT NOT NULL DEFAULT '[]'");
  if (driveAccountColumns.length && !driveAccountColumns.some((column) => column.name === "token_expires_at")) database.exec("ALTER TABLE drive_accounts ADD COLUMN token_expires_at TEXT");
  if (driveAccountColumns.length && !driveAccountColumns.some((column) => column.name === "last_validated_at")) database.exec("ALTER TABLE drive_accounts ADD COLUMN last_validated_at TEXT");
  if (driveAccountColumns.length && !driveAccountColumns.some((column) => column.name === "last_error")) database.exec("ALTER TABLE drive_accounts ADD COLUMN last_error TEXT");

  // Dynamic migrations for stock_project_settings
  const settingsColumns = database.prepare("PRAGMA table_info(stock_project_settings)").all() as unknown as { name: string }[];
  if (settingsColumns.length) {
    if (!settingsColumns.some((c) => c.name === "flip_horizontal")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN flip_horizontal INTEGER NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "show_brand_name")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN show_brand_name INTEGER NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "brand_name_text")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN brand_name_text TEXT NOT NULL DEFAULT '';");
    if (!settingsColumns.some((c) => c.name === "brand_name_layout")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN brand_name_layout TEXT NOT NULL DEFAULT 'row';");
    if (!settingsColumns.some((c) => c.name === "brand_name_color")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN brand_name_color TEXT NOT NULL DEFAULT '#ffffff';");
    if (!settingsColumns.some((c) => c.name === "selected_overlay_id")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN selected_overlay_id TEXT NOT NULL DEFAULT '';");
    if (!settingsColumns.some((c) => c.name === "headline_font_size")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN headline_font_size INTEGER NOT NULL DEFAULT 34;");
    if (!settingsColumns.some((c) => c.name === "subtitle_font_size")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN subtitle_font_size INTEGER NOT NULL DEFAULT 20;");
    if (!settingsColumns.some((c) => c.name === "tts_voice")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN tts_voice TEXT NOT NULL DEFAULT 'Kore';");
    if (!settingsColumns.some((c) => c.name === "tts_speed")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN tts_speed REAL NOT NULL DEFAULT 1.0;");
    if (!settingsColumns.some((c) => c.name === "tts_emotion")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN tts_emotion TEXT NOT NULL DEFAULT 'calm';");
    if (!settingsColumns.some((c) => c.name === "voice_volume")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN voice_volume REAL NOT NULL DEFAULT 1.0;");
    if (!settingsColumns.some((c) => c.name === "auto_ducking")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN auto_ducking INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "voice_duration_policy")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN voice_duration_policy TEXT NOT NULL DEFAULT 'fit_voice';");
    if (!settingsColumns.some((c) => c.name === "caption_style")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_style TEXT NOT NULL DEFAULT 'reels_pop';");
    if (!settingsColumns.some((c) => c.name === "caption_color")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_color TEXT NOT NULL DEFAULT 'yellow';");
    if (!settingsColumns.some((c) => c.name === "caption_position")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_position TEXT NOT NULL DEFAULT 'bottom';");
    if (!settingsColumns.some((c) => c.name === "caption_font_size")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_font_size INTEGER NOT NULL DEFAULT 56;");
    if (!settingsColumns.some((c) => c.name === "caption_words_per_line")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_words_per_line INTEGER NOT NULL DEFAULT 3;");
    if (!settingsColumns.some((c) => c.name === "caption_uppercase")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN caption_uppercase INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "auto_hook_headline")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN auto_hook_headline INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "auto_social_caption")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN auto_social_caption INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "voice_delay_seconds")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN voice_delay_seconds REAL NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "ai_tone_style")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN ai_tone_style TEXT NOT NULL DEFAULT 'hook_info';");
    if (!settingsColumns.some((c) => c.name === "use_vision_analysis")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN use_vision_analysis INTEGER NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "include_brand_cta")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN include_brand_cta INTEGER NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "engagement_goal")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN engagement_goal TEXT NOT NULL DEFAULT 'comments';");
    if (!settingsColumns.some((c) => c.name === "hook_formula")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN hook_formula TEXT NOT NULL DEFAULT 'auto';");
    if (!settingsColumns.some((c) => c.name === "comment_trigger_enabled")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN comment_trigger_enabled INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "pattern_interrupt_zoom")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN pattern_interrupt_zoom INTEGER NOT NULL DEFAULT 0;");
    if (!settingsColumns.some((c) => c.name === "auto_ai_script")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN auto_ai_script INTEGER NOT NULL DEFAULT 1;");
    if (!settingsColumns.some((c) => c.name === "comment_cta_cursor")) database.exec("ALTER TABLE stock_project_settings ADD COLUMN comment_cta_cursor INTEGER NOT NULL DEFAULT 0;");
  }

  // Ensure project_frame_overlays table exists
  database.exec(`
    CREATE TABLE IF NOT EXISTS project_frame_overlays (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      image_url TEXT NOT NULL,
      local_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_overlays_project ON project_frame_overlays(project_id);
    CREATE TABLE IF NOT EXISTS media_packages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      generation_job_id TEXT NOT NULL REFERENCES generation_jobs(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      package_type TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      cover_asset_id TEXT NOT NULL DEFAULT '',
      item_count INTEGER NOT NULL DEFAULT 0,
      canva_design_id TEXT NOT NULL DEFAULT '',
      canva_edit_url TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      video_asset_id TEXT,
      video_url TEXT,
      video_duration INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_packages_project_created ON media_packages(project_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_media_packages_generation_job ON media_packages(generation_job_id);
    CREATE TABLE IF NOT EXISTS media_package_items (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES media_packages(id) ON DELETE CASCADE,
      asset_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/png',
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE(package_id, position)
    );
    CREATE INDEX IF NOT EXISTS idx_media_package_items_package_position ON media_package_items(package_id, position ASC);
  `);

  // Dynamic migrations for media_packages (video fields)
  const pkgCols = database.prepare("PRAGMA table_info(media_packages)").all() as unknown as { name: string }[];
  if (pkgCols.length) {
    if (!pkgCols.some((c) => c.name === "video_asset_id")) {
      try { database.exec("ALTER TABLE media_packages ADD COLUMN video_asset_id TEXT;"); } catch {}
    }
    if (!pkgCols.some((c) => c.name === "video_url")) {
      try { database.exec("ALTER TABLE media_packages ADD COLUMN video_url TEXT;"); } catch {}
    }
    if (!pkgCols.some((c) => c.name === "video_duration")) {
      try { database.exec("ALTER TABLE media_packages ADD COLUMN video_duration INTEGER;"); } catch {}
    }
    if (!pkgCols.some((c) => c.name === "video_status")) {
      try { database.exec("ALTER TABLE media_packages ADD COLUMN video_status TEXT NOT NULL DEFAULT 'idle';"); } catch {}
    }
  }

  const globalAccountCount = database
    .prepare("SELECT COUNT(*) AS total FROM drive_accounts")
    .get() as { total: number };
  if (globalAccountCount.total === 0) {
    const legacyRows = database.prepare(`
      SELECT id, project_id, label, email, display_name, photo_link,
             encrypted_token_json, created_at, updated_at
      FROM project_drive_accounts
      ORDER BY updated_at DESC
    `).all() as unknown as Array<{
      id: string;
      project_id: string;
      label: string;
      email: string;
      display_name: string;
      photo_link: string;
      encrypted_token_json: string;
      created_at: string;
      updated_at: string;
    }>;

    const migration = dedupeLegacyDriveAccounts(legacyRows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      label: row.label,
      email: row.email,
      displayName: row.display_name,
      photoLink: row.photo_link,
      encryptedTokenJson: row.encrypted_token_json,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })));

    const insertAccount = database.prepare(`
      INSERT OR IGNORE INTO drive_accounts (
        id, label, email, display_name, photo_link, encrypted_token_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const assignAccount = database.prepare(`
      UPDATE stock_drive_configs SET account_id = ?, updated_at = ? WHERE project_id = ?
    `);

    for (const account of migration.accounts) {
      insertAccount.run(
        account.id,
        account.label,
        account.email,
        account.displayName,
        account.photoLink,
        account.encryptedTokenJson,
        account.createdAt,
        account.updatedAt,
      );
    }
    for (const assignment of migration.projectAssignments) {
      assignAccount.run(assignment.accountId, new Date().toISOString(), assignment.projectId);
    }
  }

  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS project_brand_strategies (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        brand_name TEXT NOT NULL DEFAULT '',
        brand_description TEXT NOT NULL DEFAULT '',
        social_channels_json TEXT NOT NULL DEFAULT '[]',
        competitors_json TEXT NOT NULL DEFAULT '[]',
        brand_identity_json TEXT NOT NULL DEFAULT '{}',
        competitor_analysis_json TEXT NOT NULL DEFAULT '{}',
        audience_voc_json TEXT NOT NULL DEFAULT '{}',
        growth_strategy_json TEXT NOT NULL DEFAULT '{}',
        generation_status TEXT NOT NULL DEFAULT 'idle', -- 'idle' | 'generating' | 'completed' | 'failed'
        current_run_id TEXT NOT NULL DEFAULT '',
        engine_type TEXT NOT NULL DEFAULT 'hermes-agent',
        skills_used_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_strategy_ideas (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        column_type TEXT NOT NULL, -- 'vertical_video', 'carousel', 'single_post', 'engagement'
        title TEXT NOT NULL,
        hook TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        structure_json TEXT NOT NULL DEFAULT '[]',
        target_channel TEXT NOT NULL DEFAULT '',
        skill_source TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'suggested', -- 'suggested' (Öneri) or 'hidden' (Gizlenmiş)
        used_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_strategy_ideas_project_col_status ON project_strategy_ideas(project_id, column_type, status);
    `);
    try {
      database.exec("ALTER TABLE project_brand_strategies ADD COLUMN generation_status TEXT NOT NULL DEFAULT 'idle';");
    } catch {}
    try {
      database.exec("ALTER TABLE project_brand_strategies ADD COLUMN current_run_id TEXT NOT NULL DEFAULT '';");
    } catch {}
    try {
      database.exec("ALTER TABLE project_brand_strategies ADD COLUMN engine_type TEXT NOT NULL DEFAULT 'hermes-agent';");
    } catch {}
    try {
      database.exec("ALTER TABLE project_brand_strategies ADD COLUMN skills_used_json TEXT NOT NULL DEFAULT '[]';");
    } catch {}
    try {
     database.exec("ALTER TABLE project_strategy_ideas ADD COLUMN skill_source TEXT NOT NULL DEFAULT '';");
    } catch {}
    try {
     database.exec("ALTER TABLE project_strategy_ideas ADD COLUMN idea_type TEXT NOT NULL DEFAULT '';");
    } catch {}
    try {
     database.exec("ALTER TABLE google_vids_accounts ADD COLUMN profile_directory TEXT NOT NULL DEFAULT 'Default';");
    } catch {}
    try {
     // signed_in | signed_out | not_found | unknown — tarayıcıdaki gerçek oturum durumu (sync ile güncellenir)
     database.exec("ALTER TABLE google_vids_accounts ADD COLUMN session_status TEXT NOT NULL DEFAULT 'unknown';");
    } catch {}
    try {
     database.exec("ALTER TABLE google_vids_accounts ADD COLUMN session_checked_at TEXT;");
    } catch {}
    try {
     database.exec("ALTER TABLE projects ADD COLUMN target_url TEXT;");
    } catch {}
    try {
     database.exec("ALTER TABLE project_social_accounts ADD COLUMN tiktok_method TEXT NOT NULL DEFAULT 'browser';");
    } catch {}

    database.exec(`
      CREATE TABLE IF NOT EXISTS project_content_series (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        main_topic TEXT NOT NULL,
        rationale TEXT NOT NULL DEFAULT '',
        episode_count INTEGER NOT NULL DEFAULT 0,
        current_index INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_content_series_proj ON project_content_series(project_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS project_series_episodes (
        id TEXT PRIMARY KEY,
        series_id TEXT NOT NULL REFERENCES project_content_series(id) ON DELETE CASCADE,
        order_index INTEGER NOT NULL,
        title TEXT NOT NULL,
        core_message TEXT NOT NULL DEFAULT '',
        key_points_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending',
        user_notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_series_episodes_series ON project_series_episodes(series_id, order_index ASC);
    `);
  } catch (err) {
    console.error("[Migration Strategy Tables Error]", err);
  }

  migrateBrandBriefs(database);
  migrateBrandDescriptions(database);
  migrateGrowth(database);
  migrateAssistantAccess(database);
  migrateAssistantStore(database);
  database.exec("PRAGMA optimize;");
  globalDatabase.__yoneticiDb = database;
  return database;
}
