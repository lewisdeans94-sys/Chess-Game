import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fromBase64, modelBundle } from '../js/model-bundle.js';

const vendor = new URL('../vendor/', import.meta.url);

test('the rebuilt model bundle is byte for byte the published one', { skip: !existsSync(vendor) && 'run get-tracker.mjs first' }, () => {
  const models = ['hand_detector', 'hand_landmarks_detector'].map((name) => {
    const { base64, bytes, ...rest } = JSON.parse(readFileSync(new URL(`${name}.json`, vendor), 'utf8'));
    const data = fromBase64(base64);
    assert.equal(data.length, bytes);
    return { ...rest, data };
  });
  const sum = createHash('sha256').update(modelBundle(models)).digest('hex');
  assert.equal(sum, 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1');
});
