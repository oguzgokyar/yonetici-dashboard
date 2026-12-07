import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

test('appendOutroToVideo concatenates main video and silent outro at target 16:9 dimensions', async () => {
  const { appendOutroToVideo } = await import('../src/lib/server/video-composer/outro-concat.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'outro-concat-'));
  try {
    const main = path.join(dir, 'main.mp4');
    const outro = path.join(dir, 'outro.mp4');
    const out = path.join(dir, 'final.mp4');

    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=640x360:r=30:d=1.2',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', main,
    ]);
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=360x640:r=30:d=0.8',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', outro,
    ]);

    await appendOutroToVideo({
      mainVideoPath: main,
      mainDurationSeconds: 1.2,
      outroPath: outro,
      outroDurationSeconds: 0.8,
      outroHasAudio: false,
      outputPath: out,
      width: 640,
      height: 360,
      fps: 30,
    });

    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out], { encoding: 'utf8' })
    );
    const vStream = probe.streams.find((s) => s.codec_type === 'video');
    assert.equal(vStream.width, 640);
    assert.equal(vStream.height, 360);
    assert.ok(Number(probe.format.duration) >= 1.9);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
