import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

test('partial settings merge preserves Stock-only fields while updating shared branding, subtitles, audio, and outro', async () => {
  const { mergePinnedSettingsRow, resolveVideoEditingWithPinnedSettings } = await import('../src/lib/server/stock-pinned-settings.ts');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, brand_json TEXT);
    CREATE TABLE stock_project_settings (
      project_id TEXT PRIMARY KEY, flip_horizontal INTEGER NOT NULL DEFAULT 0, frame_style TEXT, headline_color TEXT, subtitle_color TEXT,
      headline_font_size INTEGER, subtitle_font_size INTEGER, headline_bg_color TEXT,
      logo_position TEXT, logo_size INTEGER, show_brand_name INTEGER, brand_name_text TEXT,
      brand_name_layout TEXT, brand_name_color TEXT, selected_overlay_id TEXT,
      music_track TEXT, original_volume REAL, music_volume REAL, selected_outro_id TEXT,
      tts_voice TEXT, tts_speed REAL, tts_emotion TEXT, voice_volume REAL, auto_ducking INTEGER,
      voice_duration_policy TEXT, caption_style TEXT, caption_color TEXT, caption_position TEXT,
      caption_font_size INTEGER, caption_words_per_line INTEGER, caption_uppercase INTEGER,
      auto_hook_headline INTEGER, auto_social_caption INTEGER, voice_delay_seconds REAL,
      ai_tone_style TEXT, use_vision_analysis INTEGER, include_brand_cta INTEGER,
      engagement_goal TEXT, hook_formula TEXT, comment_trigger_enabled INTEGER,
      pattern_interrupt_zoom INTEGER, auto_ai_script INTEGER, updated_at TEXT
    );`);

  db.prepare(`INSERT INTO projects VALUES ('p1', 'Marka', '{"primaryColor":"#ff4400","logo":"/api/assets/logo","brandName":"Atölye"}')`).run();
  db.prepare(`INSERT INTO stock_project_settings (
    project_id, frame_style, headline_color, subtitle_color, headline_font_size, subtitle_font_size,
    headline_bg_color, logo_position, logo_size, show_brand_name, brand_name_text, brand_name_layout,
    brand_name_color, selected_overlay_id, music_track, original_volume, music_volume, selected_outro_id,
    tts_voice, tts_speed, tts_emotion, voice_volume, auto_ducking, voice_duration_policy,
    caption_style, caption_color, caption_position, caption_font_size, caption_words_per_line,
    caption_uppercase, auto_hook_headline, auto_social_caption, voice_delay_seconds, ai_tone_style,
    use_vision_analysis, include_brand_cta, engagement_goal, hook_formula, comment_trigger_enabled,
    pattern_interrupt_zoom, auto_ai_script, updated_at
  ) VALUES (
    'p1', 'modern_card', '#ffffff', '#cbd5e1', 34, 20, 'rgba(10, 12, 20, 0.82)',
    'top_right', 130, 0, '', 'row', '#ffffff', 'ov-99',
    '/audio/ambient_track.mp3', 0.25, 0.4, '',
    'Kore', 1.0, 'calm', 1.0, 1, 'fit_voice',
    'reels_pop', 'yellow', 'bottom', 56, 3,
    1, 1, 1, 0, 'hook_info',
    0, 0, 'comments', 'auto', 1,
    0, 0, '2026-01-01'
  )`).run();

  mergePinnedSettingsRow(db, 'p1', {
    logoPosition: 'bottom_center',
    captionStyle: 'glass_pill',
    selectedOutroId: 'outro-7',
    headlineColor: '#fef08a',
    musicVolume: 0.3,
  });

  const row = db.prepare('SELECT * FROM stock_project_settings WHERE project_id = ?').get('p1');
  assert.equal(row.frame_style, 'modern_card', 'Stock frame_style must be preserved');
  assert.equal(row.selected_overlay_id, 'ov-99', 'Stock overlay must be preserved');
  assert.equal(row.original_volume, 0.25, 'Stock original_volume must be preserved');
  assert.equal(row.auto_ai_script, 0, 'Stock auto_ai_script must be preserved');
  assert.equal(row.logo_position, 'bottom_center', 'Shared logoPosition must update');
  assert.equal(row.caption_style, 'glass_pill', 'Shared captionStyle must update');
  assert.equal(row.selected_outro_id, 'outro-7', 'Shared outro must update');
  assert.equal(row.headline_color, '#fef08a', 'Shared headlineColor must update');
  assert.equal(row.music_volume, 0.3, 'Shared musicVolume must update');

  // Also test inserting a brand-new row when project has no existing settings row yet
  db.prepare(`INSERT INTO projects VALUES ('p2', 'Yeni', '{"primaryColor":"#112233","logo":"","brandName":"Yeni Marka"}')`).run();
  mergePinnedSettingsRow(db, 'p2', {
    logoPosition: 'top_left',
    showBrandName: true,
    brandNameText: 'Yeni Marka',
  });
  const row2 = db.prepare('SELECT * FROM stock_project_settings WHERE project_id = ?').get('p2');
  assert.equal(row2.logo_position, 'top_left');
  assert.equal(row2.show_brand_name, 1);
  assert.equal(row2.brand_name_text, 'Yeni Marka');

  const resolved = resolveVideoEditingWithPinnedSettings(db, 'p1', { usePinnedSettings: true });
  assert.equal(resolved.brandBadge.logoPosition, 'bottom_center');
  assert.equal(resolved.subtitles.style, 'glass_pill');
  assert.equal(resolved.outroId, 'outro-7');
  assert.equal(resolved.textStyle.accentColor, '#ff4400');
  assert.equal(resolved.textStyle.headlineColor, '#fef08a');
});
