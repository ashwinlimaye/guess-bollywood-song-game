import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const html = readFileSync(new URL('../public/control.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../public/host.js', import.meta.url), 'utf8');

test('host controller markup defines every element the script looks up by id', () => {
  const htmlIds = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
  const scriptIds = Array.from(script.matchAll(/getElementById\('([^']+)'\)/g), (match) => match[1]);

  assert.ok(scriptIds.length > 0, 'expected host.js to look up element ids');
  for (const id of scriptIds) {
    assert.ok(htmlIds.has(id), `control.html is missing #${id} referenced by host.js`);
  }
});

test('mobile onboarding keeps a direct TV button, an empty-queue CTA, and a search-first playlist', () => {
  for (const id of [
    'cast-tv-btn',
    'tv-cast-dialog',
    'cast-qr',
    'cast-tv-url',
    'cast-share-btn',
    'cast-copy-btn',
    'cast-open-here-btn',
    'tv-link-btn',
    'empty-queue-hint',
    'hint-add-songs-btn',
    'yt-search-form',
    'starter-playlist-select',
    'add-song-form',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }

  // The TV action must not be buried behind the phone More menu again.
  assert.doesNotMatch(html, /id="open-tv-btn"/);
  assert.doesNotMatch(html, /id="open-tv-mobile-btn"/);

  // Search is the hero, quick start is secondary, link import is collapsed.
  assert.match(html, /<details class="advanced-add">/);
  assert.ok(html.indexOf('id="yt-search-form"') < html.indexOf('id="starter-playlist-select"'));
  assert.ok(html.indexOf('id="starter-playlist-select"') < html.indexOf('id="add-song-form"'));
});

test('Cast support is opt-in and the TV link flow remains available', () => {
  assert.match(script, /requestCastSession\(\)/);
  assert.match(script, /fetch\('\/api\/config'/);
  assert.match(script, /urn:x-cast:com\.guesssong\.game/);
  assert.match(html, /id="tv-link-btn"/);

  const worker = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /path === '\/api\/config'/);
  assert.match(worker, /publicConfig\(env\)/);
});

test('home offers a verified continue link but no resume paste or recent-game list', () => {
  const home = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const homeScript = readFileSync(new URL('../public/home.js', import.meta.url), 'utf8');

  assert.match(home, /id="continue-game-panel"/);
  assert.match(home, /id="help-dialog"/);
  assert.doesNotMatch(home, /id="resume-game-form"/);
  assert.doesNotMatch(home, /id="recent-games-panel"/);
  assert.match(homeScript, /api\/games\/\$\{game\.code\}\/public/);
  assert.match(homeScript, /forgetHostGame/);
});

test('host header has four icon actions and the play stage shows up next', () => {
  for (const id of ['cast-tv-btn', 'share-invite-btn', 'help-btn']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /class="brand" href="\/"/);
  assert.match(html, /src="\/app-icon\.svg"/);
  assert.match(html, /id="up-next-card"/);
  assert.match(html, /id="next-title"/);
  assert.doesNotMatch(html, /id="mobile-player"/);
  assert.match(html, /class="advanced-add"/);
});

test('search results use compact add buttons and reset after adding', () => {
  assert.match(html, /class="add-shortcuts"/);
  assert.match(html, /<summary>Quick start<\/summary>/);
  assert.match(html, /<summary>Add by link<\/summary>/);
  assert.match(script, /search-add-btn/);
  assert.match(script, /els\.searchResults\.style\.display = 'none'/);
  assert.match(script, /els\.searchInput\.value = ''/);
});

test('header stays hidden while scrolled and peeks for three seconds on a pull-down', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const file of ['host.js', 'home.js']) {
    const source = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.match(source, /header-hidden/);
    assert.match(source, /lastScrollY - 10/);
    assert.match(source, /}, 3000\)/);
  }
  assert.match(css, /body\.header-hidden \.host-tabs-shell \{[\s\S]*?top: 0/);
  assert.doesNotMatch(css, /\.chrome-hidden \.host-tabs-shell/);
  assert.match(script, /addAnchorY/);
});

test('playlist shows a collapsed played card before the current song and the rest', () => {
  assert.match(html, /id="played-card" class="played-card"/);
  assert.match(html, /id="played-summary"/);
  assert.match(html, /id="played-list"/);
  assert.ok(html.indexOf('played-card') < html.indexOf('id="queue-list"'));
  assert.match(script, /renderPlayed\(played\)/);
  assert.match(script, /songs played/);
  assert.match(script, /ordered\.push\(queue\[currentIndex\]\)/);
});

test('queue rows keep only a play-next icon and a delete icon', () => {
  assert.doesNotMatch(script, /type: 'MOVE_SONG'/);
  assert.match(script, /queue-next/);
  assert.match(script, /SELECT_SONG/);
});

test('iOS browsers get TV-link guidance instead of an unavailable web Cast session', () => {
  assert.match(script, /isIosDevice = \/iPad\|iPhone\|iPod\/\.test\(navigator\.userAgent\)/);
  assert.match(script, /navigator\.platform === 'MacIntel' && navigator\.maxTouchPoints > 1/);
  assert.match(script, /if \(isIosDevice\) return;/);
  assert.match(script, /if \(castReady && !isIosDevice\) \{/);
  assert.match(script, /isIosDevice \? 'Get the game on a TV' : 'Cast game to TV'/);
  assert.match(script, /applyIosGuidance\(\);/);
  assert.match(html, /id="cast-ios-tip"[^>]*hidden/);
  assert.match(html, /id="cast-desktop-tip"/);
});

test('desktop keeps direct Chrome casting and gets manual and no-TV guidance when it is needed', () => {
  assert.match(script, /if \(castReady && !isIosDevice\) \{/);
  assert.match(script, /const isSafariDesktop = !isIosDevice/);
  assert.match(script, /function applyDesktopGuidance\(\)/);
  assert.match(script, /AirPlay/);
  assert.match(script, /function openCastFallback\(message, options = \{\}\)/);
  assert.match(script, /if \(errorCode === 'CANCEL'\)/);
  assert.match(script, /No cast session started/);
  assert.doesNotMatch(script, /You can use the TV link instead/);
  assert.match(script, /run the queue from your phone/);
  assert.match(html, /id="cast-fallback-note"[^>]*hidden/);
  assert.match(html, /id="cast-no-tv-tip"[^>]*hidden/);
  assert.match(html, /Open TV display in a new tab/);
  assert.match(html, /private host link on your phone to control the queue/);
  assert.match(html, /cast\/AirPlay that tab/);
});

test('desktop watches for cast devices in-app instead of opening Chrome with no TV', () => {
  assert.match(script, /function castCastState\(\)/);
  assert.match(script, /function updateCastWatch\(\)/);
  assert.match(script, /function startCastWatch\(options = \{\}\)/);
  assert.match(script, /function stopCastWatch\(\)/);
  assert.match(script, /NO_DEVICES_AVAILABLE/);
  assert.match(script, /CAST_STATE_CHANGED/);
  assert.match(script, /function onCastStateChanged\(event\)/);
  assert.match(script, /Chrome did not detect a TV/);
  assert.match(script, /els\.castChromecastBtn\?\.addEventListener\('click'/);
  assert.match(script, /els\.castShareBtn\?\.addEventListener\('click'/);
  assert.match(html, /id="cast-watch-row"[^>]*hidden/);
  assert.match(html, /id="cast-chromecast-btn"[^>]*hidden/);
  assert.match(html, /Looking for a TV to cast to/);

  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /@keyframes cast-spin/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('no-TV search waits briefly before showing options and can be interrupted', () => {
  assert.match(script, /const CAST_SEARCH_MS = 2500/);
  assert.match(script, /setTimeout\(finishCastWatch, CAST_SEARCH_MS\)/);
  assert.match(script, /function syncCastSearching\(\)/);
  assert.match(script, /function finishCastWatch\(\)/);
  assert.match(script, /openCastFallback\(CAST_NO_DEVICE_TIP, \{ pending: true \}\)/);
  assert.match(script, /castWatchPending && castState !==/);
  assert.match(script, /els\.castShowOptionsBtn\?\.addEventListener\('click', finishCastWatch\)/);
  assert.match(script, /els\.castOpenHereSearchingBtn\?\.addEventListener\('click'/);
  assert.match(html, /id="cast-searching"[^>]*hidden/);
  assert.match(html, /id="cast-options"/);
  assert.match(html, /id="cast-show-options-btn"/);
  assert.match(html, /id="cast-open-here-searching-btn"/);
  assert.ok(html.indexOf('id="cast-searching"') < html.indexOf('id="cast-options"'));
});

test('Cast receiver loads the CAF framework and hands the TV session to the existing TV page', () => {
  const receiverHtml = readFileSync(new URL('../public/receiver.html', import.meta.url), 'utf8');
  const receiverJs = readFileSync(new URL('../public/receiver.js', import.meta.url), 'utf8');

  assert.match(receiverHtml, /caf_receiver\/v3\/cast_receiver_framework\.js/);
  assert.match(receiverHtml, /id="receiver-frame"/);
  assert.match(receiverJs, /urn:x-cast:com\.guesssong\.game/);
  assert.match(receiverJs, /\/tv\/\$\{code\}\?cast=1#hostKey=/);
});
