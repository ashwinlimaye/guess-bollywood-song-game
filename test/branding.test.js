import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('default game name uses the current product name', () => {
  for (const file of ['src/index.js', 'src/game-room.js', 'public/home.js', 'public/session.js']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /Bollywood Song Game/, `${file} still uses the old default name`);
  }
  const worker = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /'Guess Song Game'/);
});

test('every browser view declares the app icon', () => {
  for (const file of ['index.html', 'control.html', 'guest.html', 'tv.html']) {
    const html = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.match(html, /rel="icon" href="\/app-icon\.svg"/, `${file} is missing the app icon`);
  }
});
