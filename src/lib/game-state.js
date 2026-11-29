import { STARTER_PLAYLISTS } from '../data/starter-playlists.js';

export const MAX_QUEUE_SIZE = 100;
export const MAX_PLAYLIST_IMPORT = 25;
export const ROOM_IDLE_MS = 60 * 60 * 1000;

export function createGameState() {
  return {
    queue: [],
    played: [],
    currentIndex: -1,
    durationSeconds: 8,
    phase: 'IDLE',
    actionNonce: 0,
    lastAction: null,
    tvConnected: false,
    tvAudioUnlocked: false,
    tvError: null,
    remainingSeconds: 8,
    revealVideoOnTv: true,
    showGuestQrOnTv: false,
  };
}

export function clampDuration(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 8;
  return Math.max(3, Math.min(30, Math.round(number)));
}

export function isRoomExpired(room, now = Date.now()) {
  return !room || !Number.isFinite(room.lastActivity) || now - room.lastActivity >= ROOM_IDLE_MS;
}

export function publicRoomState(room) {
  const { hostHash: _ignoredHostHash, rateLimits: _ignoredRateLimits, ...state } = room.state || {};
  return {
    ...state,
    code: room.code,
    name: room.name,
    createdAt: room.createdAt,
    expiresAt: room.lastActivity + ROOM_IDLE_MS,
  };
}

function normalizeCurrentIndex(state) {
  if (state.queue.length === 0) {
    state.currentIndex = -1;
    state.phase = 'IDLE';
  } else if (state.currentIndex < 0) {
    state.currentIndex = 0;
  } else if (state.currentIndex >= state.queue.length) {
    state.currentIndex = state.queue.length - 1;
  }
}

function sampleToSong(sample) {
  return {
    id: crypto.randomUUID(),
    videoId: sample.videoId,
    url: `https://www.youtube.com/watch?v=${sample.videoId}`,
    title: sample.title,
    author: sample.author,
    thumbnail: `https://i.ytimg.com/vi/${sample.videoId}/hqdefault.jpg`,
    startSeconds: 0,
    addedBy: 'Host',
  };
}

export function applyCommand(state, body) {
  const type = body?.type;
  state.tvError = null;

  switch (type) {
    case 'ADD_SONG': {
      if (!body.song || typeof body.song !== 'object') {
        return { error: 'No song was provided.' };
      }
      if (state.queue.length >= MAX_QUEUE_SIZE) {
        return { error: `The queue is full (${MAX_QUEUE_SIZE} songs maximum).` };
      }
      state.queue.push(body.song);
      if (state.currentIndex === -1) state.currentIndex = 0;
      return { ok: true, song: body.song };
    }

    case 'ADD_PLAYLIST': {
      if (!Array.isArray(body.songs) || body.songs.length === 0) {
        return { error: 'The playlist did not contain any playable songs.' };
      }
      const availableSlots = MAX_QUEUE_SIZE - state.queue.length;
      if (availableSlots <= 0) {
        return { error: `The queue is full (${MAX_QUEUE_SIZE} songs maximum).` };
      }
      const songsToAdd = body.songs.slice(0, Math.min(MAX_PLAYLIST_IMPORT, availableSlots));
      state.queue.push(...songsToAdd);
      if (state.currentIndex === -1) state.currentIndex = 0;
      return { ok: true, addedCount: songsToAdd.length, songs: songsToAdd };
    }

    case 'LOAD_STARTER_PLAYLIST': {
      const playlist = STARTER_PLAYLISTS.find((item) => item.id === body.playlistId);
      if (!playlist) return { error: 'Unknown starter playlist.' };
      const existingIds = new Set(state.queue.map((song) => song.videoId));
      let addedCount = 0;
      for (const song of playlist.songs) {
        if (state.queue.length >= MAX_QUEUE_SIZE || addedCount >= MAX_PLAYLIST_IMPORT) break;
        if (!existingIds.has(song.videoId)) {
          state.queue.push(sampleToSong(song));
          existingIds.add(song.videoId);
          addedCount += 1;
        }
      }
      if (state.currentIndex === -1 && state.queue.length > 0) state.currentIndex = 0;
      return { ok: true, addedCount, playlistName: playlist.name };
    }

    case 'REMOVE_SONG': {
      const index = state.queue.findIndex((song) => song.id === body.id);
      if (index !== -1) {
        const removedCurrent = index === state.currentIndex;
        state.queue.splice(index, 1);
        if (index < state.currentIndex) state.currentIndex -= 1;
        normalizeCurrentIndex(state);
        if (removedCurrent) {
          state.phase = 'IDLE';
          state.remainingSeconds = state.durationSeconds;
          state.lastAction = 'RESET';
          state.actionNonce += 1;
        }
      }
      return { ok: true };
    }

    case 'MOVE_SONG': {
      const index = state.queue.findIndex((song) => song.id === body.id);
      const targetIndex = index + (body.direction === 'up' ? -1 : 1);
      if (index !== -1 && targetIndex >= 0 && targetIndex < state.queue.length) {
        const [item] = state.queue.splice(index, 1);
        state.queue.splice(targetIndex, 0, item);
        if (state.currentIndex === index) {
          state.currentIndex = targetIndex;
        } else if (state.currentIndex === targetIndex) {
          state.currentIndex = index;
        }
      }
      return { ok: true };
    }

    case 'UPDATE_SONG': {
      const song = state.queue.find((item) => item.id === body.id);
      if (song) {
        if (typeof body.title === 'string' && body.title.trim()) {
          song.title = body.title.trim().slice(0, 200);
        }
        if (body.startSeconds !== undefined) {
          song.startSeconds = Math.max(0, Math.min(86400, Math.floor(Number(body.startSeconds) || 0)));
        }
      }
      return { ok: true };
    }

    case 'CLEAR_QUEUE':
      state.queue = [];
      state.played = [];
      state.currentIndex = -1;
      state.phase = 'IDLE';
      state.remainingSeconds = state.durationSeconds;
      state.lastAction = 'RESET';
      state.actionNonce += 1;
      return { ok: true };

    case 'SELECT_SONG': {
      const index = state.queue.findIndex((song) => song.id === body.id);
      if (index !== -1) {
        state.currentIndex = index;
        state.phase = 'IDLE';
        state.remainingSeconds = state.durationSeconds;
        state.lastAction = 'RESET';
        state.actionNonce += 1;
      }
      return { ok: true };
    }

    case 'SET_DURATION':
      state.durationSeconds = clampDuration(body.durationSeconds);
      if (state.phase === 'IDLE') state.remainingSeconds = state.durationSeconds;
      return { ok: true };

    case 'SET_REVEAL_VIDEO':
      state.revealVideoOnTv = Boolean(body.revealVideoOnTv);
      return { ok: true };

    case 'SET_SHOW_GUEST_QR':
      state.showGuestQrOnTv = Boolean(body.showGuestQrOnTv);
      return { ok: true };

    case 'PLAY':
    case 'PLAY_AGAIN':
      if (state.currentIndex === -1 || !state.queue[state.currentIndex]) {
        return { error: 'No song selected.' };
      }
      state.phase = 'LOADING';
      state.remainingSeconds = state.durationSeconds;
      state.lastAction = type;
      state.actionNonce += 1;
      return { ok: true };

    case 'REVEAL':
      if (state.currentIndex === -1 || !state.queue[state.currentIndex]) {
        return { error: 'No song selected.' };
      }
      state.phase = 'REVEALED';
      state.remainingSeconds = 60;
      state.lastAction = 'REVEAL';
      state.actionNonce += 1;
      return { ok: true };

    case 'STOP':
      state.remainingSeconds = 0;
      state.lastAction = 'STOP';
      state.actionNonce += 1;
      if (state.phase !== 'REVEALED') state.phase = 'IDLE';
      return { ok: true };

    case 'NEXT': {
      if (state.queue.length === 0) return { ok: true };
      // Finishing a song moves it out of the active queue into played history.
      if (!Array.isArray(state.played)) state.played = [];
      const index = state.currentIndex >= 0 && state.currentIndex < state.queue.length
        ? state.currentIndex
        : 0;
      const [finished] = state.queue.splice(index, 1);
      if (finished) state.played.push(finished);
      state.currentIndex = state.queue.length === 0 ? -1 : Math.min(index, state.queue.length - 1);
      state.phase = 'IDLE';
      state.remainingSeconds = state.durationSeconds;
      state.lastAction = 'RESET';
      state.actionNonce += 1;
      return { ok: true };
    }

    case 'RESET':
      state.phase = 'IDLE';
      state.remainingSeconds = state.durationSeconds;
      state.lastAction = 'RESET';
      state.actionNonce += 1;
      return { ok: true };

    default:
      return { error: `Unknown command: ${String(type || '').slice(0, 40)}` };
  }
}
