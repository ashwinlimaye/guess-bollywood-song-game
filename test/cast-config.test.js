import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicConfig } from '../src/lib/config.js';

test('public config exposes only the public Cast app id', () => {
  assert.deepEqual(publicConfig({}), { castAppId: '' });
  assert.deepEqual(publicConfig({ CAST_APP_ID: undefined }), { castAppId: '' });
  assert.deepEqual(publicConfig({ CAST_APP_ID: '  ' }), { castAppId: '' });
  assert.deepEqual(publicConfig({ CAST_APP_ID: '  A1B2C3D4  ' }), { castAppId: 'A1B2C3D4' });
});

test('public config rejects unsafe or malformed Cast app ids', () => {
  for (const value of ['../evil', 'abc!"', '###', 'ab', 'x'.repeat(40), '  <script>  ']) {
    assert.equal(publicConfig({ CAST_APP_ID: value }).castAppId, '');
  }
});
