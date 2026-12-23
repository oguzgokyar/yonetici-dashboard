import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const concept = () => loader()('src/lib/brand-concept.ts');

test('normalizeBrandConcept keeps valid logoPolicy and defaults invalid to keep', () => {
  const m = concept();
  assert.equal(m.normalizeBrandConcept({ logoPolicy: 'interpret' }).logoPolicy, 'interpret');
  assert.equal(m.normalizeBrandConcept({ logoPolicy: 'bogus' }).logoPolicy, 'keep');
  assert.equal(m.normalizeBrandConcept(null).logoPolicy, 'keep');
});

test('brandConceptInstruction states the logo rule unless regenerate', () => {
  const m = concept();
  assert.match(m.brandConceptInstruction({ summary: 'x', logoPolicy: 'keep' }), /Logo kuralı/);
  assert.doesNotMatch(m.brandConceptInstruction({ summary: 'x', logoPolicy: 'regenerate' }), /Logo kuralı/);
});
