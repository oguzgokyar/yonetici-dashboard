import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const policy = () => loader()('src/lib/brand-logo-policy.ts');

test('normalizeLogoPolicy defaults to keep and accepts valid values', () => {
  const m = policy();
  assert.equal(m.normalizeLogoPolicy(undefined), 'keep');
  assert.equal(m.normalizeLogoPolicy('bogus'), 'keep');
  assert.equal(m.normalizeLogoPolicy('interpret'), 'interpret');
  assert.equal(m.normalizeLogoPolicy('regenerate'), 'regenerate');
});

test('reference mode mapping round-trips', () => {
  const m = policy();
  assert.equal(m.referenceModeFromLogoPolicy('keep'), 'keep');
  assert.equal(m.referenceModeFromLogoPolicy('interpret'), 'evolve');
  assert.equal(m.referenceModeFromLogoPolicy('regenerate'), 'none');
  assert.equal(m.logoPolicyFromReferenceMode('keep'), 'keep');
  assert.equal(m.logoPolicyFromReferenceMode('evolve'), 'interpret');
  assert.equal(m.logoPolicyFromReferenceMode('none'), 'regenerate');
  assert.equal(m.logoPolicyFromReferenceMode('custom'), 'regenerate');
});

test('official logo is attached everywhere except logos+regenerate', () => {
  const m = policy();
  assert.equal(m.shouldAttachOfficialLogo('regenerate', 'logos'), false);
  assert.equal(m.shouldAttachOfficialLogo('regenerate', 'avatars'), true);
  assert.equal(m.shouldAttachOfficialLogo('keep', 'logos'), true);
  assert.equal(m.shouldAttachOfficialLogo('interpret', 'logos'), true);
  assert.equal(m.shouldAttachOfficialLogo('keep', 'banners'), true);
});

test('prompt lines lock the logo for social assets', () => {
  const m = policy();
  const text = m.logoPromptLines('regenerate', 'avatars', true).join('\n');
  assert.match(text, /official logo/i);
  assert.match(text, /Do NOT redraw/);
  assert.deepEqual(m.logoPromptLines('keep', 'avatars', false), []);
  assert.deepEqual(m.logoPromptLines('regenerate', 'logos', true), []);
});

test('logo variants: keep reproduces, interpret modernizes', () => {
  const m = policy();
  assert.match(m.logoPromptLines('keep', 'logos', true).join('\n'), /SAME logo/);
  assert.match(m.logoPromptLines('interpret', 'logos', true).join('\n'), /recognis/i);
});

test('variation line never invites a new logo when locked', () => {
  const m = policy();
  const locked = m.variationLine(123456, true);
  assert.doesNotMatch(locked, /Fresh original/);
  assert.match(locked, /never the logo/i);
  assert.match(m.variationLine(123456, false), /Fresh original/);
});

test('palette lock: regenerate is free, keep locks existing colors', () => {
  const m = policy();
  const current = { updatedAt: '2026-12-23T00:00:00Z', groundColor: '#FFFFFF', primaryColor: '#112233', secondaryColor: '#445566', accentColor: '#778899' };
  assert.deepEqual(m.lockedPaletteOverrides('regenerate', current, {}), {});
  assert.deepEqual(m.lockedPaletteOverrides('keep', current, {}), {
    groundColor: '#FFFFFF', primaryColor: '#112233', secondaryColor: '#445566', accentColor: '#778899',
  });
});

test('palette lock: unset concept falls back to brand colors only', () => {
  const m = policy();
  const out = m.lockedPaletteOverrides('interpret', { updatedAt: '', primaryColor: '#6d5dfc' }, { primaryColor: '#FF0000', secondaryColor: 'kırmızı' });
  assert.deepEqual(out, { primaryColor: '#FF0000' });
  assert.equal(m.lockedPaletteInstruction({}), '');
  assert.match(m.lockedPaletteInstruction(out), /#FF0000/);
});
