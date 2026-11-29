import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const html = readFileSync(new URL('../public/tv.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../public/tv.js', import.meta.url), 'utf8');

test('TV markup includes the optional iOS playback hints', () => {
  assert.match(html, /id="audio-overlay-ios-tip"[^>]*hidden/);
  assert.match(html, /id="tv-ios-tap-tip"/);
  assert.match(script, /isIosDevice && els\.audioOverlayIosTip\) els\.audioOverlayIosTip\.hidden = false/);
});

test('iOS keeps a cued song armed and asks for a tap instead of reporting failure', () => {
  assert.match(script, /isIosDevice = \/iPad\|iPhone\|iPod\/\.test\(navigator\.userAgent\)/);
  assert.match(script, /if \(isIosDevice\) \{[\s\S]*?waitingForIosTap = true;[\s\S]*?phase: 'LOADING'/);
  assert.match(script, /On iPhone or iPad, tap the video once to start playback/);
  assert.match(script, /      return;\n    }\n\n    snippetMode = false;/);
  assert.match(script, /void reportTvStatus\(\{ tvConnected: true, tvAudioUnlocked: false \}\);/);
});

test('a confirmed playing video clears the tap hint and reports the TV as ready', () => {
  assert.match(script, /if \(isIosDevice \|\| playbackErrorReported\) \{[\s\S]*?tvAudioUnlocked: true, tvError: null/);
  assert.match(script, /clearIosWait\(\);/);
  assert.match(script, /playbackErrorReported = true;/);
  assert.match(script, /showTerminal[\s\S]*?clearIosWait\(\);/);
});
