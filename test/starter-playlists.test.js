import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { STARTER_PLAYLISTS, starterPlaylistSummaries } from '../src/data/starter-playlists.js';

const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

test('there are exactly three sanitized starter playlists', () => {
  assert.equal(STARTER_PLAYLISTS.length, 3);
  assert.deepEqual(
    STARTER_PLAYLISTS.map((playlist) => playlist.id),
    ['bollywood-party', 'nineties-favourites', 'two-thousands-classics']
  );

  for (const playlist of STARTER_PLAYLISTS) {
    assert.ok(playlist.name);
    assert.ok(playlist.description);
    assert.ok(Array.isArray(playlist.songs));
    assert.ok(playlist.songs.length > 0);
    assert.ok(playlist.songs.length <= 25);

    const ids = new Set();
    for (const song of playlist.songs) {
      assert.match(song.videoId, VIDEO_ID_PATTERN);
      assert.ok(!ids.has(song.videoId), `duplicate starter video ${song.videoId}`);
      ids.add(song.videoId);
      assert.ok(song.title);
      assert.ok(song.author);
      assert.deepEqual(
        Object.keys(song).sort(),
        ['author', 'title', 'videoId'],
        'starter songs contain only public YouTube metadata'
      );
    }
  }
});

test('starter summaries expose counts but not song payloads', () => {
  const summaries = starterPlaylistSummaries();
  assert.equal(summaries.length, 3);
  for (const [index, summary] of summaries.entries()) {
    assert.deepEqual(Object.keys(summary).sort(), ['description', 'id', 'name', 'songCount']);
    assert.equal(summary.songCount, STARTER_PLAYLISTS[index].songs.length);
    assert.equal(summary.songs, undefined);
  }
});

test('starter source does not include local private queue data', async () => {
  const source = await readFile(new URL('../src/data/starter-playlists.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /queue-data\.json/);
  assert.doesNotMatch(source, /guestName/);
  assert.doesNotMatch(source, /hostHash/);
});
