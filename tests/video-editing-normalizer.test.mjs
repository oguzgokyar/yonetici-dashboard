import test from 'node:test';
import assert from 'node:assert/strict';

test('normalizes legacy RSS audio/caption settings into shared VideoEditingConfig and resolves dimensions', async () => {
  const { normalizeLegacyRssEditingConfig, resolveVideoDimensions } = await import('../src/lib/video-editing/normalizer.ts');

  assert.deepEqual(resolveVideoDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(resolveVideoDimensions('16:9'), { width: 1920, height: 1080 });
  assert.deepEqual(resolveVideoDimensions('1:1'), { width: 1080, height: 1080 });

  const migrated = normalizeLegacyRssEditingConfig({
    voiceActor: 'Fenrir',
    voiceSpeed: 1.15,
    voiceEmotion: 'urgent',
    captionStyle: 'tiktok_pop',
    captionColor: 'cyan',
    includeMusic: true,
    musicDucking: '-24dB',
  });

  assert.equal(migrated.subtitles.style, 'reels_pop');
  assert.equal(migrated.subtitles.color, 'cyan');
  assert.equal(migrated.audioMix.ttsVoice, 'Fenrir');
  assert.equal(migrated.audioMix.ttsSpeed, 1.15);
  assert.equal(migrated.audioMix.ttsEmotion, 'urgent');
  assert.equal(migrated.audioMix.musicTrack, '/audio/ambient_track.mp3');
  assert.equal(migrated.audioMix.autoDucking, true);
  assert.ok(migrated.audioMix.musicVolume <= 0.25);

  const boldMigrated = normalizeLegacyRssEditingConfig({
    captionStyle: 'bold_box',
    includeMusic: false,
  });
  assert.equal(boldMigrated.subtitles.style, 'bold_headline_bar');
  assert.equal(boldMigrated.audioMix.musicTrack, 'none');
  assert.equal(boldMigrated.audioMix.musicVolume, 0);

  const cleanMigrated = normalizeLegacyRssEditingConfig({
    captionStyle: 'cinema_clean',
  });
  assert.equal(cleanMigrated.subtitles.style, 'editorial_clean');
});
