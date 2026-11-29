import { GameRoom } from './game-room.js';
import { RateLimiter } from './rate-limiter.js';
import { starterPlaylistSummaries } from './data/starter-playlists.js';
import { publicConfig } from './lib/config.js';
import { json, readJson, withSecurityHeaders } from './lib/http.js';
import { randomRoomCode, randomToken, sha256 } from './lib/security.js';

export { GameRoom, RateLimiter };

const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

async function createGame(request, env) {
  const body = await readJson(request, 4096);
  const name = typeof body.name === 'string' && body.name.trim()
    ? body.name.trim().slice(0, 60)
    : 'Bollywood Song Game';

  const clientIp = (request.headers.get('CF-Connecting-IP') || '').trim().slice(0, 64) || 'local-development';
  const clientKey = await sha256(clientIp);
  let limit;
  try {
    const limiterId = env.RATE_LIMITER.idFromName('game-creation-v1');
    const limitResponse = await env.RATE_LIMITER.get(limiterId).fetch('https://rate-limiter/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: clientKey, limit: 5, windowSeconds: 3600 }),
    });
    if (!limitResponse.ok) throw new Error(`Rate limiter status ${limitResponse.status}`);
    limit = await limitResponse.json();
  } catch (error) {
    console.error('Rate limiter failed:', error);
    return json({ error: 'Game creation is temporarily unavailable. Please try again.' }, 503);
  }
  if (!limit || limit.allowed !== true) {
    return json(
      { error: 'Too many games created from this network. Please try again later.' },
      429,
      { 'Retry-After': limit?.retryAfter || 60 }
    );
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomRoomCode();
    const hostToken = randomToken();
    const hostHash = await sha256(hostToken);
    const roomId = env.GAME_ROOM.idFromName(code);
    const response = await env.GAME_ROOM.get(roomId).fetch('https://game/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name, hostHash }),
    });
    if (response.status === 409) continue;
    if (!response.ok) return json({ error: 'Could not create the game.' }, 500);

    const origin = new URL(request.url).origin;
    const hostPath = `/control/${code}`;
    const guestPath = `/guest/${code}`;
    return json({
      code,
      name,
      hostToken,
      hostUrl: `${origin}${hostPath}#hostKey=${encodeURIComponent(hostToken)}`,
      guestUrl: `${origin}${guestPath}`,
    }, 201);
  }
  return json({ error: 'Could not allocate a game code. Please try again.' }, 503);
}

async function roomRequest(request, env, match) {
  const code = match[1].toUpperCase();
  if (!ROOM_CODE_PATTERN.test(code)) return json({ error: 'Invalid game code.' }, 400);
  const endpoint = (match[2] || 'public').toLowerCase();
  const method = request.method;
  const allowedMethods = {
    public: ['GET'],
    state: ['GET'],
    events: ['GET'],
    search: ['GET'],
    'guest-add': ['POST'],
    command: ['POST'],
    'tv-status': ['POST'],
  };
  if (!allowedMethods[endpoint]) return json({ error: 'Not found.' }, 404);
  if (!allowedMethods[endpoint].includes(method)) {
    return json({ error: 'Method not allowed.' }, 405, { Allow: allowedMethods[endpoint].join(', ') });
  }

  const source = new URL(request.url);
  const target = new URL(`https://game/${endpoint}`);
  target.search = source.search;
  const roomId = env.GAME_ROOM.idFromName(code);
  return env.GAME_ROOM.get(roomId).fetch(new Request(target, request));
}

async function servePage(request, env, pathname) {
  const url = new URL(pathname, request.url);
  const response = await env.ASSETS.fetch(new Request(url, request));
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-cache');
  return withSecurityHeaders(new Response(response.body, { status: response.status, headers }));
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;

      if (path === '/api/games') {
        if (request.method === 'POST') return await createGame(request, env);
        return json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
      }
      if (path === '/api/starter-playlists') {
        if (request.method === 'GET') return json({ playlists: starterPlaylistSummaries() });
        return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
      }
      if (path === '/api/config') {
        if (request.method === 'GET') return json(publicConfig(env));
        return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
      }

      const apiMatch = path.match(/^\/api\/games\/([A-Za-z0-9]{6})(?:\/(public|state|events|search|guest-add|command|tv-status))?\/?$/);
      if (apiMatch) return await roomRequest(request, env, apiMatch);

      const pageMatch = path.match(/^\/(control|guest|tv)\/([A-Za-z0-9]{6})\/?$/);
      if (pageMatch && request.method === 'GET') {
        if (!ROOM_CODE_PATTERN.test(pageMatch[2].toUpperCase())) return json({ error: 'Invalid game code.' }, 400);
        return await servePage(request, env, `/${pageMatch[1]}`);
      }
      if (['/control', '/guest', '/tv'].includes(path)) {
        return Response.redirect(`${url.origin}/`, 302);
      }

      if (path.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
      if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
      return withSecurityHeaders(await env.ASSETS.fetch(request));
    } catch (error) {
      console.error('Request failed:', error);
      const message = error instanceof Error ? error.message : '';
      if (/Request body|valid JSON|JSON object/.test(message)) {
        return json({ error: message }, 400);
      }
      return json({ error: 'The request failed. Please try again.' }, 500);
    }
  },
};
