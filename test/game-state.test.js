import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommand,
  clampDuration,
  createGameState,
  isRoomExpired,
  MAX_PLAYLIST_IMPORT,
  MAX_QUEUE_SIZE,
  publicRoomState,
  ROOM_IDLE_MS,
} from '../src/lib/game-state.js';

function songs(count, prefix = 'song') {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    videoId: `vid${String(index).padStart(8, '0')}`,
  }));
}

function fillQueue(state, count) {
  state.queue.push(...songs(count));
  state.currentIndex = 0;
}

test('createGameState starts with a safe idle state', () => {
  const state = createGameState();
  assert.deepEqual(state.queue, []);
  assert.deepEqual(state.played, []);
  assert.equal(state.currentIndex, -1);
  assert.equal(state.durationSeconds, 8);
  assert.equal(state.phase, 'IDLE');
  assert.equal(state.tvConnected, false);
  assert.equal(state.tvAudioUnlocked, false);
  assert.equal(state.hostHash, undefined);
});

test('ADD_SONG selects the first song and validates the payload', () => {
  const state = createGameState();
  assert.match(applyCommand(state, { type: 'ADD_SONG' }).error, /No song/);

  const song = { id: 'one', videoId: 'abcdefghijk' };
  assert.equal(applyCommand(state, { type: 'ADD_SONG', song }).ok, true);
  assert.equal(state.queue.length, 1);
  assert.equal(state.currentIndex, 0);
  assert.equal(state.phase, 'IDLE');
});

test('ADD_PLAYLIST caps imported songs at 25 and fills only available queue slots', () => {
  const state = createGameState();
  const first = applyCommand(state, { type: 'ADD_PLAYLIST', songs: songs(40) });
  assert.equal(first.ok, true);
  assert.equal(first.addedCount, MAX_PLAYLIST_IMPORT);
  assert.equal(state.queue.length, 25);

  fillQueue(state, MAX_QUEUE_SIZE - state.queue.length);
  assert.equal(state.queue.length, MAX_QUEUE_SIZE);

  const secondState = createGameState();
  fillQueue(secondState, MAX_QUEUE_SIZE - 3);
  const second = applyCommand(secondState, { type: 'ADD_PLAYLIST', songs: songs(10, 'later') });
  assert.equal(second.addedCount, 3);
  assert.equal(secondState.queue.length, MAX_QUEUE_SIZE);
});

test('queue cannot exceed 100 songs', () => {
  const state = createGameState();
  fillQueue(state, MAX_QUEUE_SIZE);
  const result = applyCommand(state, { type: 'ADD_SONG', song: { id: 'extra', videoId: 'abcdefghijk' } });
  assert.match(result.error, /queue is full/i);
  assert.equal(state.queue.length, MAX_QUEUE_SIZE);

  const playlist = applyCommand(state, { type: 'ADD_PLAYLIST', songs: songs(3, 'extra') });
  assert.match(playlist.error, /queue is full/i);
  assert.equal(state.queue.length, MAX_QUEUE_SIZE);
});

test('starter playlists load as sanitized songs and do not duplicate existing videos', () => {
  const state = createGameState();
  const first = applyCommand(state, { type: 'LOAD_STARTER_PLAYLIST', playlistId: 'bollywood-party' });
  assert.equal(first.ok, true);
  assert.equal(first.playlistName, 'Bollywood Party Hits');
  assert.equal(first.addedCount, 4);
  assert.equal(state.queue.length, 4);
  assert.equal(state.currentIndex, 0);

  for (const song of state.queue) {
    assert.match(song.url, /^https:\/\/www\.youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}$/);
    assert.equal(song.addedBy, 'Host');
    assert.equal(song.hostHash, undefined);
    assert.equal(song.guestName, undefined);
  }

  const again = applyCommand(state, { type: 'LOAD_STARTER_PLAYLIST', playlistId: 'bollywood-party' });
  assert.equal(again.addedCount, 0);
  assert.equal(state.queue.length, 4);
  assert.match(applyCommand(state, { type: 'LOAD_STARTER_PLAYLIST', playlistId: 'missing' }).error, /Unknown/);
});

test('removing and moving songs keeps the current index valid', () => {
  const state = createGameState();
  state.queue.push(
    { id: 'a', videoId: 'aaaaaaaaaaa' },
    { id: 'b', videoId: 'bbbbbbbbbbb' },
    { id: 'c', videoId: 'ccccccccccc' }
  );

  applyCommand(state, { type: 'SELECT_SONG', id: 'b' });
  assert.equal(state.currentIndex, 1);

  applyCommand(state, { type: 'MOVE_SONG', id: 'b', direction: 'up' });
  assert.equal(state.queue[0].id, 'b');
  assert.equal(state.currentIndex, 0);

  applyCommand(state, { type: 'MOVE_SONG', id: 'b', direction: 'down' });
  assert.equal(state.queue[1].id, 'b');
  assert.equal(state.currentIndex, 1);

  const nonceBeforeRemove = state.actionNonce;
  applyCommand(state, { type: 'REMOVE_SONG', id: 'b' });
  assert.equal(state.queue.length, 2);
  assert.equal(state.currentIndex, 1);
  assert.equal(state.phase, 'IDLE');
  assert.equal(state.lastAction, 'RESET');
  assert.equal(state.actionNonce, nonceBeforeRemove + 1);

  applyCommand(state, { type: 'REMOVE_SONG', id: 'c' });
  assert.equal(state.currentIndex, 0);
  applyCommand(state, { type: 'REMOVE_SONG', id: 'a' });
  assert.equal(state.queue.length, 0);
  assert.equal(state.currentIndex, -1);
  assert.equal(state.phase, 'IDLE');
});

test('NEXT moves a finished song into played history and does not wrap around', () => {
  const state = createGameState();
  assert.deepEqual(state.played, []);
  applyCommand(state, { type: 'ADD_PLAYLIST', songs: songs(3) });

  applyCommand(state, { type: 'NEXT' });
  assert.deepEqual(state.queue.map((song) => song.id), ['song-1', 'song-2']);
  assert.deepEqual(state.played.map((song) => song.id), ['song-0']);
  assert.equal(state.currentIndex, 0);

  applyCommand(state, { type: 'NEXT' });
  applyCommand(state, { type: 'NEXT' });
  assert.deepEqual(state.queue, []);
  assert.equal(state.currentIndex, -1);
  assert.deepEqual(state.played.map((song) => song.id), ['song-0', 'song-1', 'song-2']);

  applyCommand(state, { type: 'NEXT' });
  assert.equal(state.played.length, 3);
});

test('CLEAR_QUEUE also forgets played songs', () => {
  const state = createGameState();
  applyCommand(state, { type: 'ADD_PLAYLIST', songs: songs(2) });
  applyCommand(state, { type: 'NEXT' });
  assert.equal(state.played.length, 1);
  applyCommand(state, { type: 'CLEAR_QUEUE' });
  assert.deepEqual(state.queue, []);
  assert.deepEqual(state.played, []);
});

test('playback commands require a selected song and advance the action nonce', () => {
  const state = createGameState();
  assert.match(applyCommand(state, { type: 'PLAY' }).error, /No song/);
  assert.match(applyCommand(state, { type: 'REVEAL' }).error, /No song/);

  applyCommand(state, { type: 'ADD_SONG', song: { id: 'a', videoId: 'aaaaaaaaaaa' } });
  const before = state.actionNonce;
  applyCommand(state, { type: 'PLAY' });
  assert.equal(state.phase, 'LOADING');
  assert.equal(state.actionNonce, before + 1);
  applyCommand(state, { type: 'REVEAL' });
  assert.equal(state.phase, 'REVEALED');
  assert.equal(state.remainingSeconds, 60);
  applyCommand(state, { type: 'NEXT' });
  assert.equal(state.phase, 'IDLE');
  assert.equal(state.actionNonce, before + 3);
});

test('duration is clamped and unknown commands return a friendly error', () => {
  assert.equal(clampDuration(1), 3);
  assert.equal(clampDuration(30), 30);
  assert.equal(clampDuration(31), 30);
  assert.equal(clampDuration('12'), 12);
  assert.equal(clampDuration('nope'), 8);

  const state = createGameState();
  applyCommand(state, { type: 'SET_DURATION', durationSeconds: 99 });
  assert.equal(state.durationSeconds, 30);
  assert.match(applyCommand(state, { type: 'NOT_A_COMMAND' }).error, /Unknown command/);
});

test('room expiry is exactly one hour after the last activity', () => {
  const room = { lastActivity: 1_000_000 };
  assert.equal(ROOM_IDLE_MS, 3_600_000);
  assert.equal(isRoomExpired(room, room.lastActivity + ROOM_IDLE_MS - 1), false);
  assert.equal(isRoomExpired(room, room.lastActivity + ROOM_IDLE_MS), true);
  assert.equal(isRoomExpired(null), true);
  assert.equal(isRoomExpired(undefined), true);
  assert.equal(isRoomExpired({}, room.lastActivity), true, 'malformed room data expires instead of living forever');
});

test('public room state never exposes the host hash', () => {
  const room = {
    code: 'ABC234',
    name: 'Test room',
    hostHash: 'a'.repeat(64),
    createdAt: 10,
    lastActivity: 20,
    state: {
      queue: [],
      phase: 'IDLE',
      hostHash: 'should-not-leak',
      rateLimits: { secret: [1] },
    },
  };
  const publicState = publicRoomState(room);
  assert.equal(publicState.code, 'ABC234');
  assert.equal(publicState.name, 'Test room');
  assert.equal(publicState.expiresAt, 20 + ROOM_IDLE_MS);
  assert.equal(Object.hasOwn(publicState, 'hostHash'), false);
  assert.equal(Object.hasOwn(publicState, 'rateLimits'), false);
});
