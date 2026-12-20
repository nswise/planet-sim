// tools/serve.mjs: requests map to files inside the game folder, never outside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileFor, MIME } from '../tools/serve.mjs';

const root = resolve('/tmp/game');
test('the front page is the full-size moon', () => {
  assert.equal(fileFor(root, '/'), resolve(root, 'world.html'));
});
test('query strings and fragments are ignored', () => {
  assert.equal(fileFor(root, '/build/world.js?v=2#x'), resolve(root, 'build/world.js'));
});
test('requests cannot leave the game folder', () => {
  assert.equal(fileFor(root, '/../etc/passwd'), null);
  assert.equal(fileFor(root, '/%2e%2e/%2e%2e/etc/passwd'), null);
  assert.equal(fileFor(root, '/%E0%A4%A'), null);
});
test('scripts are served as JavaScript', () => {
  assert.match(MIME['.js'], /javascript/);
});
