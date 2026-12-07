import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const model = () => loader()('src/lib/brand-description.ts');

test('legacy document and user brief are preserved as one text, without approval', () => {
  const m = model();
  const old = {
    brief: {
      offering: 'Kartondan mekanizmalar',
      vision: 'Gelecekte robotik',
    },
    document: {
      valueProposition: 'Çocuklar üretir',
      contentPillars: 'Maker, dijital üretim, girişimcilik, değerler',
    },
  };
  const text = m.resolveDescription(null, old, 'Kısa eski metin');
  for (const phrase of ['Kartondan mekanizmalar', 'Gelecekte robotik', 'Çocuklar üretir', 'Maker']) {
    assert.ok(text.includes(phrase), `Expected phrase "${phrase}" to be preserved`);
  }
  assert.equal(m.resolveDescription('Kullanıcının son metni', old, 'Kısa eski metin'), 'Kullanıcının son metni');
});

test('manual freeform text has no schema or approval requirement', () => {
  const m = model();
  assert.equal(m.validateDescription('  Başlıksız tek açıklamam.  '), 'Başlıksız tek açıklamam.');
  assert.equal(m.validateDescription(''), '');
  assert.throws(() => m.validateDescription('x'.repeat(20001)), /20000/);
  assert.throws(() => m.validateDescription({}), /metin/);
  assert.throws(() => m.validateDescription(123), /metin/);
});

test('legacy fallback resolution and oversized legacy text never silently truncate', () => {
  const m = model();
  assert.equal(m.resolveDescription(null, null, '  Eski strateji açıklaması  '), 'Eski strateji açıklaması');
  assert.equal(m.resolveDescription(null, { brief: {}, document: {} }, ''), '');
  assert.equal(m.resolveDescription('', { brief: { offering: 'Eski' } }, 'Fallback'), '');

  const oversized = {
    brief: { offering: 'a'.repeat(12000) },
    document: { valueProposition: 'b'.repeat(9000) },
  };
  assert.throws(() => m.resolveDescription(null, oversized, ''), /20000/);
});
