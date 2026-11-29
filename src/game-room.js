import { DurableObject } from 'cloudflare:workers';
import {
  applyCommand,
  createGameState,
  isRoomExpired,
  MAX_PLAYLIST_IMPORT,
  MAX_QUEUE_SIZE,
  publicRoomState,
  ROOM_IDLE_MS,
} from './lib/game-state.js';
import { bearerToken, constantTimeEqual, sha256 } from './lib/security.js';
import { json, readJson } from './lib/http.js';
import {
  extractYouTubeId,
  extractYouTubePlaylistId,
  fetchYouTubeMeta,
  fetchYouTubePlaylist,
  searchYouTube,
} from './lib/youtube.js';

const ROOM_KEY = 'room-v1';
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const HOST_HASH_PATTERN = /^[a-f0-9]{64}$/;
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const TV_PHASES = new Set(['IDLE', 'LOADING', 'PLAYING_SNIPPET', 'GUESSING', 'REVEALED']);

function cleanText(value, maximum, fallback = '') {
  return typeof value === 'string' ? value.trim().slice(0, maximum) || fallback : fallback;
}

function startTime(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(86400, Math.floor(number))) : 0;
}

function playlistError(error) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('No playable videos')) return 'No playable videos were found in this playlist.';
  if (message.includes('private or unavailable')) {
    return 'Could not read this playlist. It may be private or unavailable.';
  }
  return 'Could not import that YouTube playlist. Check that it is public and try again.';
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.expirePromise = null;
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get(ROOM_KEY)) || null;
      if (this.room && isRoomExpired(this.room)) await this.expireRoom();
    });
  }

  publicState() {
    return this.room ? publicRoomState(this.room) : null;
  }

  async saveRoom(touch = false) {
    if (!this.room) return;
    if (touch) this.room.lastActivity = Date.now();
    if (isRoomExpired(this.room)) {
      await this.expireRoom();
      return;
    }
    await this.ctx.storage.put(ROOM_KEY, this.room);
    await this.ctx.storage.setAlarm(this.room.lastActivity + ROOM_IDLE_MS);
  }

  async expireRoom() {
    if (this.expirePromise) return this.expirePromise;
    this.expirePromise = (async () => {
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.close(1000, 'Game expired');
        } catch {
          // The socket may already be closed.
        }
      }
      this.room = null;
      try {
        await this.ctx.storage.deleteAlarm();
      } catch {
        // No alarm may be scheduled.
      }
      try {
        await this.ctx.storage.deleteAll();
      } finally {
        this.expirePromise = null;
      }
    })();
    return this.expirePromise;
  }

  async liveRoom() {
    if (!this.room) return null;
    if (isRoomExpired(this.room)) {
      await this.expireRoom();
      return null;
    }
    return this.room;
  }

  async authorized(request) {
    const token = bearerToken(request);
    if (!token || !this.room) return false;
    const tokenHash = await sha256(token);
    return constantTimeEqual(tokenHash, this.room.hostHash);
  }

  consumeRateLimit(kind, maximum, windowMs) {
    const now = Date.now();
    this.room.rateLimits ||= {};
    const recent = (this.room.rateLimits[kind] || []).filter((timestamp) => now - timestamp < windowMs);
    if (recent.length >= maximum) {
      this.room.rateLimits[kind] = recent;
      return Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    }
    recent.push(now);
    this.room.rateLimits[kind] = recent;
    return 0;
  }

  broadcastState() {
    if (!this.room) return;
    const message = JSON.stringify({ type: 'state', state: this.publicState() });
    for (const socket of this.ctx.getWebSockets()) {
      const session = socket.deserializeAttachment() || {};
      if (!session.authenticated || session.roomCreatedAt !== this.room.createdAt) continue;
      try {
        socket.send(message);
      } catch {
        // Closed sockets are removed by Cloudflare.
      }
    }
  }

  async addMedia(body, addedBy) {
    const room = this.room;
    if (!room) return { error: 'Game not found or expired.' };
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) return { error: 'Paste a YouTube video or playlist link.' };
    if (room.state.queue.length >= MAX_QUEUE_SIZE) {
      return { error: `The queue is full (${MAX_QUEUE_SIZE} songs maximum).` };
    }

    // A watch/share URL with both v= and list= is a video request; importing the
    // whole mix would surprise the person who pasted it.
    const videoId = extractYouTubeId(url);
    if (videoId) {
      const meta = await fetchYouTubeMeta(videoId);
      if (this.room !== room) return { error: 'Game not found or expired.' };
      const song = {
        id: crypto.randomUUID(),
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: cleanText(body.customTitle, 200) || cleanText(meta.title, 200, `YouTube Video (${videoId})`),
        author: cleanText(meta.author, 200),
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        startSeconds: startTime(body.startSeconds),
        addedBy,
      };
      return applyCommand(room.state, { type: 'ADD_SONG', song });
    }

    const playlistId = extractYouTubePlaylistId(url);
    if (!playlistId) return { error: 'Enter a valid public YouTube video or playlist URL.' };

    let playlist;
    try {
      playlist = await fetchYouTubePlaylist(playlistId, MAX_PLAYLIST_IMPORT);
    } catch (error) {
      return { error: playlistError(error) };
    }
    if (this.room !== room) return { error: 'Game not found or expired.' };
    const videos = (playlist.videos || []).filter((video) => VIDEO_ID_PATTERN.test(video?.videoId || ''));
    if (videos.length === 0) return { error: 'No playable videos were found in this playlist.' };
    const songs = videos.map((video) => ({
      id: crypto.randomUUID(),
      videoId: video.videoId,
      url: `https://www.youtube.com/watch?v=${video.videoId}`,
      title: cleanText(video.title, 200, `YouTube Video (${video.videoId})`),
      author: cleanText(video.author, 200),
      thumbnail: `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
      startSeconds: startTime(body.startSeconds),
      addedBy,
    }));
    const result = applyCommand(room.state, { type: 'ADD_PLAYLIST', songs });
    return { ...result, playlistTitle: cleanText(playlist.title, 200, 'YouTube playlist') };
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/create') {
      const body = await readJson(request, 4096);
      if (this.expirePromise) await this.expirePromise;
      const code = cleanText(body.code, 6).toUpperCase();
      const hostHash = typeof body.hostHash === 'string' ? body.hostHash.trim().toLowerCase() : '';
      if (!ROOM_CODE_PATTERN.test(code) || !HOST_HASH_PATTERN.test(hostHash)) {
        return json({ error: 'Invalid room creation request.' }, 400);
      }
      if (this.room && !isRoomExpired(this.room)) return json({ error: 'Room code collision.' }, 409);
      if (this.room) await this.expireRoom();
      const now = Date.now();
      this.room = {
        code,
        name: cleanText(body.name, 60, 'Bollywood Song Game'),
        hostHash,
        createdAt: now,
        lastActivity: now,
        state: createGameState(),
        rateLimits: {},
      };
      await this.saveRoom();
      return json({ ok: true, code: this.room.code, name: this.room.name }, 201);
    }

    const room = await this.liveRoom();
    if (!room) return json({ error: 'Game not found or expired.' }, 404);

    if (request.method === 'GET' && url.pathname === '/public') {
      return json({ code: room.code, name: room.name });
    }

    if (request.method === 'GET' && url.pathname === '/events') {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
        return json({ error: 'Expected a WebSocket upgrade.' }, 426);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ authenticated: false });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === 'GET' && url.pathname === '/search') {
      const query = cleanText(url.searchParams.get('q'), 120);
      if (!query) return json({ error: 'Missing search query.' }, 400);
      const retryAfter = this.consumeRateLimit('search', 30, 60_000);
      await this.saveRoom();
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      if (retryAfter) return json({ error: 'Too many searches. Please wait a moment.' }, 429, { 'Retry-After': retryAfter });
      try {
        const results = await searchYouTube(query, 3);
        if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
        return json({ results });
      } catch (error) {
        console.error('YouTube search failed:', error);
        return json({ error: 'YouTube search is unavailable right now. Please try again.' }, 502);
      }
    }

    if (request.method === 'POST' && url.pathname === '/guest-add') {
      const retryAfter = this.consumeRateLimit('guestAdd', 20, 60_000);
      await this.saveRoom();
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      if (retryAfter) return json({ error: 'Too many submissions. Please wait a moment.' }, 429, { 'Retry-After': retryAfter });
      const body = await readJson(request);
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      const addedBy = cleanText(body.guestName, 32, 'Guest');
      const result = await this.addMedia(body, addedBy);
      if (result.error) return json(result, 400);
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      await this.saveRoom(true);
      this.broadcastState();
      return json({
        ok: true,
        title: result.song?.title,
        addedBy,
        addedCount: result.addedCount || 1,
        playlistTitle: result.playlistTitle,
      });
    }

    if (!(await this.authorized(request))) {
      return json({ error: 'Host authentication failed. Use the private host resume link.' }, 401);
    }

    if (request.method === 'GET' && url.pathname === '/state') {
      return json(this.publicState());
    }

    if (request.method === 'POST' && url.pathname === '/command') {
      const body = await readJson(request);
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      const result = body.type === 'ADD_SONG'
        ? await this.addMedia(body, 'Host')
        : applyCommand(room.state, body);
      if (result.error) return json(result, 400);
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      await this.saveRoom(true);
      this.broadcastState();
      return json({ ...result, state: this.publicState() });
    }

    if (request.method === 'POST' && url.pathname === '/tv-status') {
      const body = await readJson(request, 8192);
      if (this.room !== room) return json({ error: 'Game not found or expired.' }, 404);
      if (typeof body.tvConnected === 'boolean') room.state.tvConnected = body.tvConnected;
      if (typeof body.tvAudioUnlocked === 'boolean') room.state.tvAudioUnlocked = body.tvAudioUnlocked;
      if (TV_PHASES.has(body.phase)) room.state.phase = body.phase;
      if (Number.isFinite(body.remainingSeconds)) {
        room.state.remainingSeconds = Math.max(0, Math.min(3600, Math.round(body.remainingSeconds)));
      }
      if (body.tvError === null || typeof body.tvError === 'string') {
        room.state.tvError = body.tvError === null ? null : body.tvError.slice(0, 300);
      }
      await this.saveRoom(true);
      this.broadcastState();
      return json({ ok: true });
    }

    return json({ error: 'Not found.' }, 404);
  }

  async webSocketMessage(socket, message) {
    const session = socket.deserializeAttachment() || {};
    if (session.authenticated) return;
    if (typeof message !== 'string' || message.length > 8192) {
      socket.close(4001, 'Authentication required');
      return;
    }

    let body;
    try {
      body = JSON.parse(message);
    } catch {
      socket.close(4001, 'Authentication required');
      return;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      socket.close(4001, 'Authentication required');
      return;
    }
    const room = await this.liveRoom();
    const tokenHash = body.type === 'AUTH' && typeof body.token === 'string' ? await sha256(body.token) : '';
    if (!room || this.room !== room || !constantTimeEqual(tokenHash, room.hostHash) || !['host', 'tv'].includes(body.role)) {
      socket.close(4001, 'Invalid host credentials');
      return;
    }

    socket.serializeAttachment({ authenticated: true, role: body.role, roomCreatedAt: room.createdAt });
    if (body.role === 'tv') {
      if (this.room !== room) {
        socket.close(4001, 'Invalid host credentials');
        return;
      }
      room.state.tvConnected = true;
      await this.saveRoom(true);
      this.broadcastState();
    } else {
      socket.send(JSON.stringify({ type: 'state', state: this.publicState() }));
    }
  }

  async webSocketClose(socket) {
    const session = socket.deserializeAttachment() || {};
    if (!session.authenticated || session.role !== 'tv') return;
    const room = await this.liveRoom();
    if (!room || this.room !== room || session.roomCreatedAt !== room.createdAt) return;
    const anotherTv = this.ctx.getWebSockets().some((other) => {
      if (other === socket) return false;
      const otherSession = other.deserializeAttachment() || {};
      return Boolean(
        otherSession.authenticated
        && otherSession.role === 'tv'
        && otherSession.roomCreatedAt === room.createdAt
      );
    });
    if (!anotherTv) {
      room.state.tvConnected = false;
      room.state.tvAudioUnlocked = false;
      await this.saveRoom();
      this.broadcastState();
    }
  }

  async webSocketError(socket) {
    await this.webSocketClose(socket);
  }

  async alarm() {
    if (!this.room || isRoomExpired(this.room)) {
      await this.expireRoom();
      return;
    }
    await this.ctx.storage.setAlarm(this.room.lastActivity + ROOM_IDLE_MS);
  }
}
