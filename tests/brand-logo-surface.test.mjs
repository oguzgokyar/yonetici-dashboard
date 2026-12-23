import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const surface = () => loader()('src/lib/brand-logo-surface.ts');
const policy = () => loader()('src/lib/brand-logo-policy.ts');
const concept = () => loader()('src/lib/brand-concept.ts');

test('normalizeLogoSurface defaults to auto', () => {
  const m = surface();
  assert.equal(m.normalizeLogoSurface(undefined), 'auto');
  assert.equal(m.normalizeLogoSurface('bogus'), 'auto');
  assert.equal(m.normalizeLogoSurface('dark'), 'dark');
  assert.equal(m.normalizeLogoSurface('light'), 'light');
  assert.equal(m.normalizeLogoStudioSurface('both'), 'both');
  assert.equal(m.normalizeLogoStudioSurface('nope'), 'brand');
});

test('surfaceFromLuminance thresholds', () => {
  const m = surface();
  assert.deepEqual(m.surfaceFromLuminance(35), { surface: 'dark', confident: true });
  assert.deepEqual(m.surfaceFromLuminance(230), { surface: 'light', confident: true });
  assert.deepEqual(m.surfaceFromLuminance(135), { surface: 'light', confident: false });
});

test('hex helpers', () => {
  const m = surface();
  assert.ok(m.hexLuminance('#1F2428') < 60);
  assert.ok(m.hexLuminance('#E5E2DD') > 200);
  assert.equal(m.isDarkHex('#1F2428'), true);
  assert.equal(m.isDarkHex('#E5E2DD'), false);
  assert.equal(m.isDarkHex('kırmızı'), false);
});

test('resolveEffectiveSurface: auto uses sample, falls back to light', () => {
  const m = surface();
  assert.equal(m.resolveEffectiveSurface('auto', { surface: 'dark' }), 'dark');
  assert.equal(m.resolveEffectiveSurface('auto', undefined), 'light');
  assert.equal(m.resolveEffectiveSurface('light', { surface: 'dark' }), 'light');
  assert.equal(m.resolveEffectiveSurface('dark', undefined), 'dark');
});

test('resolveSurfaceColors: dark surface overrides light ground with logo background', () => {
  const m = surface();
  const sample = { surface: 'dark', backgroundHex: '#1F2428', foregroundHex: '#F2F2F2' };
  const out = m.resolveSurfaceColors('dark', '#E5E2DD', sample);
  assert.equal(out.surface, 'dark');
  assert.equal(out.background, '#1F2428');
  assert.equal(out.foreground, '#F2F2F2');
  assert.equal(out.paletteMismatch, true);
});

test('resolveSurfaceColors: dark ground in palette is kept', () => {
  const m = surface();
  const out = m.resolveSurfaceColors('dark', '#101820', { surface: 'dark', backgroundHex: '#1F2428' });
  assert.equal(out.background, '#101820');
  assert.equal(out.paletteMismatch, false);
});

test('resolveSurfaceColors: dark without sample uses neutral dark', () => {
  const m = surface();
  const out = m.resolveSurfaceColors('dark', '#FDFBF7', undefined);
  assert.equal(m.isDarkHex(out.background), true);
  assert.equal(m.isDarkHex(out.foreground), false);
});

test('resolveSurfaceColors: light keeps ground; dark ground gets replaced', () => {
  const m = surface();
  assert.equal(m.resolveSurfaceColors('light', '#E5E2DD', undefined).background, '#E5E2DD');
  assert.equal(m.resolveSurfaceColors('light', undefined, undefined).background, '#FDFBF7');
  const flipped = m.resolveSurfaceColors('light', '#101820', { surface: 'light', backgroundHex: '#FFFFFF' });
  assert.equal(flipped.background, '#FFFFFF');
  assert.equal(flipped.paletteMismatch, true);
});

test('surfacePromptLines: dark contract forbids dark-on-light', () => {
  const m = surface();
  const text = m.surfacePromptLines({ surface: 'dark', background: '#1F2428', foreground: '#F2F2F2' }).join('\n');
  assert.match(text, /SURFACE CONTRACT/);
  assert.match(text, /#1F2428/);
  assert.match(text, /light tones/i);
  assert.match(text, /Never render a dark-on-light/i);
  const light = m.surfacePromptLines({ surface: 'light', background: '#FDFBF7' }).join('\n');
  assert.match(light, /dark tones/i);
});

test('lightingLine differs per surface', () => {
  const m = surface();
  assert.match(m.lightingLine('dark'), /low-key/i);
  assert.match(m.lightingLine('light'), /softbox/i);
});

test('surfaceMatches checks output edge luminance', () => {
  const m = surface();
  assert.equal(m.surfaceMatches('dark', 60), true);
  assert.equal(m.surfaceMatches('dark', 200), false);
  assert.equal(m.surfaceMatches('light', 200), true);
  assert.equal(m.surfaceMatches('light', 60), false);
});

test('studioSurfaces expands both/brand', () => {
  const m = surface();
  assert.deepEqual(m.studioSurfaces('both', 'dark'), ['dark', 'light']);
  assert.deepEqual(m.studioSurfaces('brand', 'dark'), ['dark']);
  assert.deepEqual(m.studioSurfaces('light', 'dark'), ['light']);
});

test('logo keep prompt preserves polarity instead of allowing color treatment', () => {
  const text = policy().logoPromptLines('keep', 'logos', true).join('\n');
  assert.doesNotMatch(text, /color treatment/i);
  assert.match(text, /polarity/i);
});

test('palette lock skips ground when it conflicts with dark logo surface', () => {
  const m = policy();
  const current = { updatedAt: 'x', groundColor: '#E5E2DD', primaryColor: '#3A3F44', secondaryColor: '#5A6168', accentColor: '#C29B38' };
  const out = m.lockedPaletteOverrides('keep', current, {}, 'dark');
  assert.equal(out.groundColor, undefined);
  assert.equal(out.accentColor, '#C29B38');
  assert.equal(m.lockedPaletteOverrides('keep', current, {}, 'light').groundColor, '#E5E2DD');
  assert.equal(m.lockedPaletteOverrides('keep', current, {}).groundColor, '#E5E2DD');
});

test('brand concept normalizes logoSurface and sample', () => {
  const m = concept();
  assert.equal(m.normalizeBrandConcept({}).logoSurface, 'auto');
  assert.equal(m.normalizeBrandConcept({ logoSurface: 'dark' }).logoSurface, 'dark');
  assert.equal(m.normalizeBrandConcept({ logoSurface: 'x' }).logoSurface, 'auto');
  const s = { surface: 'dark', backgroundHex: '#1F2428', foregroundHex: '#F2F2F2', edgeLuminance: 34, confident: true, logoKey: 'k' };
  assert.deepEqual(m.normalizeBrandConcept({ logoSurfaceSample: s }).logoSurfaceSample, s);
  assert.equal(m.normalizeBrandConcept({ logoSurfaceSample: 'junk' }).logoSurfaceSample, undefined);
});

test('colorContractLine: dark uses light foreground, light keeps 60-30-10', () => {
  const m = surface();
  const pal = { primary: '#3A3F44', secondary: '#5A6168', accent: '#C29B38' };
  const dark = m.colorContractLine({ surface: 'dark', background: '#1F2428', foreground: '#F2F2F2' }, pal);
  assert.match(dark, /60% Ground #1F2428/);
  assert.match(dark, /#F2F2F2/);
  assert.match(dark, /#C29B38/);
  const light = m.colorContractLine({ surface: 'light', background: '#E5E2DD' }, pal);
  assert.equal(light, 'Color Contract: 60% Ground #E5E2DD, 30% Structure #5A6168, 10% Primary Action #3A3F44, Accent Highlight #C29B38.');
});

test('conceptSurfaceInstruction: dark asks for dark ground, light keeps airy ground', () => {
  const m = surface();
  const dark = m.conceptSurfaceInstruction('dark', { surface: 'dark', backgroundHex: '#1F2428', foregroundHex: '#F2F2F2' });
  assert.match(dark, /KOYU ZEMİN/);
  assert.match(dark, /#1F2428/);
  assert.match(dark, /açık tonlu/);
  const light = m.conceptSurfaceInstruction('light', undefined);
  assert.match(light, /AÇIK ZEMİN/);
});

test('preserveSurfaceFields keeps logoSurface/sample from existing concept', () => {
  const m = surface();
  const existing = { logoSurface: 'dark', logoSurfaceSample: { surface: 'dark', backgroundHex: '#1F2428' } };
  assert.deepEqual(m.preserveSurfaceFields({ summary: 'x' }, existing), { summary: 'x', logoSurface: 'dark', logoSurfaceSample: existing.logoSurfaceSample });
  assert.equal(m.preserveSurfaceFields({ logoSurface: 'light' }, existing).logoSurface, 'light');
  assert.equal(m.preserveSurfaceFields({ logoSurfaceSample: { surface: 'light' } }, existing).logoSurfaceSample.surface, 'dark');
});
