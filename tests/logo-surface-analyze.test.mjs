import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import crypto from 'node:crypto';
import { loader } from './growth-test-loader.mjs';

const mod = () => loader({ sharp: { default: sharp }, 'node:crypto': { default: crypto } })('src/lib/server/logo-surface.ts');

async function logoOn(bg, fg, { alpha = false } = {}) {
  const w = 520, h = 160;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${alpha ? '' : `<rect width="${w}" height="${h}" fill="${bg}"/>`}<rect x="140" y="50" width="240" height="60" fill="${fg}"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

test('dark JPEG-like logo (Betonax) → dark surface with light foreground', async () => {
  const s = await mod().analyzeLogoSurface(await logoOn('#1F2428', '#F2F2F2'), 'k1');
  assert.equal(s.surface, 'dark');
  assert.equal(s.confident, true);
  assert.equal(s.backgroundHex, '#1F2428');
  assert.equal(s.foregroundHex, '#F2F2F2');
  assert.equal(s.logoKey, 'k1');
});

test('light logo → light surface with dark foreground', async () => {
  const s = await mod().analyzeLogoSurface(await logoOn('#FFFFFF', '#222222'));
  assert.equal(s.surface, 'light');
  assert.equal(s.backgroundHex, '#FFFFFF');
  assert.equal(s.foregroundHex, '#222222');
});

test('transparent white logo → needs dark surface', async () => {
  const s = await mod().analyzeLogoSurface(await logoOn(null, '#FFFFFF', { alpha: true }));
  assert.equal(s.surface, 'dark');
  assert.equal(s.backgroundHex, undefined);
});

test('transparent dark logo → light surface', async () => {
  const s = await mod().analyzeLogoSurface(await logoOn(null, '#111111', { alpha: true }));
  assert.equal(s.surface, 'light');
});

test('edgeLuminance measures output background', async () => {
  const m = mod();
  assert.ok((await m.edgeLuminance(await logoOn('#1F2428', '#FFFFFF'))) < 60);
  assert.ok((await m.edgeLuminance(await logoOn('#F5F2EC', '#111111'))) > 200);
});

test('logoKeyOf hashes data URIs and keeps URLs', () => {
  const m = mod();
  assert.equal(m.logoKeyOf('/api/assets/abc'), '/api/assets/abc');
  assert.match(m.logoKeyOf('data:image/png;base64,AAAA'), /^sha1:[0-9a-f]{16}$/);
});
