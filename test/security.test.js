import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bearerToken,
  constantTimeEqual,
  randomRoomCode,
  randomToken,
  sha256,
} from '../src/lib/security.js';

test('randomRoomCode uses the unambiguous public alphabet and expected length', () => {
  const codes = new Set();
  for (let index = 0; index < 200; index += 1) {
    const code = randomRoomCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.doesNotMatch(code, /[IO01]/);
    codes.add(code);
  }
  assert.ok(codes.size > 190);
});

test('randomToken produces URL-safe tokens with enough entropy', () => {
  const tokens = new Set();
  for (let index = 0; index < 100; index += 1) {
    const token = randomToken();
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.ok(token.length >= 32);
    tokens.add(token);
  }
  assert.equal(tokens.size, 100);
});

test('sha256 hashes host tokens without storing plaintext', async () => {
  assert.equal(
    await sha256(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  const token = 'private-host-token';
  const hash = await sha256(token);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(await sha256(token), hash);
});

test('constantTimeEqual compares hashes and rejects missing values', () => {
  assert.equal(constantTimeEqual('abc', 'abc'), true);
  assert.equal(constantTimeEqual('abc', 'abd'), false);
  assert.equal(constantTimeEqual('abc', 'abcd'), false);
  assert.equal(constantTimeEqual('', ''), true);
  assert.equal(constantTimeEqual(undefined, undefined), false);
  assert.equal(constantTimeEqual('abc', undefined), false);
});

test('bearerToken only accepts Bearer credentials', () => {
  const request = (authorization) => new Request('https://example.com', {
    headers: authorization === undefined ? {} : { Authorization: authorization },
  });
  assert.equal(bearerToken(request('Bearer abc.def')), 'abc.def');
  assert.equal(bearerToken(request('bearer   abc.def  ')), 'abc.def');
  assert.equal(bearerToken(request('Basic abc.def')), '');
  assert.equal(bearerToken(request('Bearer')), '');
  assert.equal(bearerToken(request(undefined)), '');
});
