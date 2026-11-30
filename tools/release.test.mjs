import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { nextVersion } = require('./version.js');

test('steps the patch digit by one', () => {
  assert.equal(nextVersion('0.1.0'), '0.1.1');
  assert.equal(nextVersion('0.1.1'), '0.1.2');
  assert.equal(nextVersion('0.1.8'), '0.1.9');
});

test('carries into the minor digit instead of reaching ten', () => {
  assert.equal(nextVersion('0.1.9'), '0.2.0');
  assert.equal(nextVersion('0.2.9'), '0.3.0');
  assert.equal(nextVersion('0.0.9'), '0.1.0');
});

test('carries through a full minor digit', () => {
  assert.equal(nextVersion('0.9.9'), '1.0.0');
  assert.equal(nextVersion('1.9.9'), '2.0.0');
});

test('never produces a two-digit field', () => {
  let version = '0.1.0';
  for (let step = 0; step < 200; step++) {
    version = nextVersion(version);
    assert.match(version, /^\d+\.\d+\.\d+$/, version);
    for (const field of version.split('.')) assert.ok(Number(field) < 10, `${version} has a field of ten or more`);
  }
});

test('ignores a leading v', () => {
  assert.equal(nextVersion('v0.1.9'), '0.2.0');
});
