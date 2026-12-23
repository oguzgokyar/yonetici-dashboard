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

test('renderWithSurfaceCheck: match on first try → no retry', async () => {
  const m = mod();
  const calls = [];
  const out = await m.renderWithSurfaceCheck('dark', async (r) => { calls.push(r); return { bytes: Buffer.from('a'), mimeType: 'image/png' }; }, async () => 40);
  assert.equal(calls.length, 1);
  assert.equal(out.warning, undefined);
});

test('renderWithSurfaceCheck: mismatch → one retry with correction, fixed', async () => {
  const m = mod();
  const calls = [];
  const lums = [220, 40];
  const out = await m.renderWithSurfaceCheck('dark', async (r) => { calls.push(r); return { bytes: Buffer.from(String(calls.length)), mimeType: 'image/png' }; }, async () => lums.shift());
  assert.equal(calls.length, 2);
  assert.match(calls[1], /MUST be DARK/);
  assert.equal(out.bytes.toString(), '2');
  assert.equal(out.warning, undefined);
});

test('renderWithSurfaceCheck: still mismatched → warning, no third try', async () => {
  const m = mod();
  let n = 0;
  const out = await m.renderWithSurfaceCheck('dark', async () => { n++; return { bytes: Buffer.from('x'), mimeType: 'image/png' }; }, async () => 230);
  assert.equal(n, 2);
  assert.match(out.warning, /Zemin tonu/);
});

test('renderWithSurfaceCheck: null render → null', async () => {
  const out = await mod().renderWithSurfaceCheck('light', async () => null, async () => 0);
  assert.equal(out, null);
});

test('ensureLogoSurfaceSample: cache hit, miss, missing logo, load failure', async () => {
  const m = mod();
  const png = await logoOn('#1F2428', '#F2F2F2');
  let loads = 0;
  const load = async () => { loads++; return { bytes: png, mimeType: 'image/png' }; };
  const first = await m.ensureLogoSurfaceSample('/api/assets/a', undefined, load);
  assert.equal(first.changed, true);
  assert.equal(first.sample.surface, 'dark');
  assert.equal(first.sample.logoKey, '/api/assets/a');
  const hit = await m.ensureLogoSurfaceSample('/api/assets/a', first.sample, load);
  assert.equal(hit.changed, false);
  assert.equal(loads, 1);
  const other = await m.ensureLogoSurfaceSample('/api/assets/b', first.sample, load);
  assert.equal(other.changed, true);
  assert.equal(loads, 2);
  const none = await m.ensureLogoSurfaceSample('', first.sample, load);
  assert.deepEqual(none, { sample: undefined, changed: true });
  const fail = await m.ensureLogoSurfaceSample('/api/assets/c', first.sample, async () => null);
  assert.deepEqual(fail, { sample: undefined, changed: false });
});
