import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loader } from './growth-test-loader.mjs';

test('loads real packaged instructions and hashes the exact prompt bodies', () => {
  const { loadBrandSpecialists } = loader()('src/lib/server/brand-document-specialists.ts');
  const specialists = loadBrandSpecialists();
  assert.deepEqual(specialists.map(s => s.slug), ['business-strategist', 'brand-guardian', 'social-media-research']);
  assert.match(specialists[0].instructions, /Strategy is a choice about what NOT to do/);
  assert.match(specialists[1].instructions, /Messaging Architecture/);
  assert.match(specialists[2].instructions, /Brand Learning/);
  for (const specialist of specialists) {
    assert.equal(specialist.fingerprint, createHash('sha256').update(specialist.instructions).digest('hex'));
    assert.ok(specialist.source.length > 0);
  }
});

test('missing or altered required guidance fails closed, never generic fallback', () => {
  const { validateBrandSpecialists } = loader()('src/lib/server/brand-document-specialists.ts');
  assert.throws(() => validateBrandSpecialists([]), /uzman/i);
  assert.throws(() => validateBrandSpecialists([{ slug: 'business-strategist', instructions: '' }]), /uzman/i);
});
