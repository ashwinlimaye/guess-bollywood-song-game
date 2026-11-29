import { DurableObject } from 'cloudflare:workers';
import { json, readJson } from './lib/http.js';

const WINDOWS_KEY = 'windows-v1';
const MAX_TRACKED_CLIENTS = 1000;

export class RateLimiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.windows = Object.create(null);
    ctx.blockConcurrencyWhile(async () => {
      const stored = (await ctx.storage.get(WINDOWS_KEY)) || {};
      this.windows = Object.assign(Object.create(null), stored);
    });
  }

  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const { key, limit = 5, windowSeconds = 3600 } = await readJson(request, 4096);
    if (typeof key !== 'string' || !key) return json({ error: 'Missing rate-limit key.' }, 400);

    const now = Date.now();
    const windowMs = Math.max(60, Math.min(86400, Number(windowSeconds) || 3600)) * 1000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const current = Object.hasOwn(this.windows, key) ? this.windows[key] : undefined;
    const count = current?.windowStart === windowStart ? current.count + 1 : 1;
    this.windows[key] = { windowStart, count };

    for (const [client, value] of Object.entries(this.windows)) {
      if (now - value.windowStart >= windowMs) delete this.windows[client];
    }
    const clients = Object.keys(this.windows);
    if (clients.length > MAX_TRACKED_CLIENTS) {
      clients
        .filter((client) => client !== key)
        .sort((left, right) => this.windows[left].windowStart - this.windows[right].windowStart)
        .slice(0, clients.length - MAX_TRACKED_CLIENTS)
        .forEach((client) => delete this.windows[client]);
    }
    await this.ctx.storage.put(WINDOWS_KEY, this.windows);

    const allowed = count <= Math.max(1, Math.min(100, Number(limit) || 5));
    return json({
      allowed,
      retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
    });
  }
}
