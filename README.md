# Guess Bollywood Song Game

**Try it live:** [guess-bollywood-song-game.widgetlabs.workers.dev](https://guess-bollywood-song-game.widgetlabs.workers.dev)

A party game for guessing Bollywood songs from short YouTube clips. One person hosts, a shared screen plays the clips, and guests submit songs from their phones. Rooms are temporary and isolated, and players do not need accounts.

Built as a single Cloudflare Worker with static assets and SQLite-backed Durable Objects.

## How to play

1. Open the live app and create a room.
2. Open the **TV Display** on the screen everyone will watch and click once to unlock browser audio. If you are using a TV, open it on a connected device or use your browser's tab-casting feature.
3. Add one of the three starter playlists, search YouTube, or paste a video or playlist link.
4. Share the guest link or QR code. Guests can search and submit songs, but they cannot control playback or reveal answers.
5. Use **Play Snippet**, **Reveal**, and **Next** from the host controller. Snippets can be set from 3 to 30 seconds.

> **Security warning:** The guest link is public write access: anyone with it can see the game name and submit songs, subject to rate limits. The private host resume link grants full control of the room, so never share it with guests. There are no accounts and no host-token recovery; save the resume link somewhere safe. This app is for casual party games, not sensitive information.

## Features

- **Room-isolated games.** Each six-character room code has its own `GameRoom` Durable Object, keeping queues, playback state, and submissions separate.
- **Live host, TV, and guest views.** The host controller and TV display stay in sync over WebSockets, while guests submit from a phone-friendly page.
- **Private host resume link.** The host token travels in the URL fragment and is stored only as a hash on the server, so the link can restore host control on another device.
- **Automatic cleanup.** Rooms expire after about an hour of inactivity, closing open sockets and deleting stored room data.
- **Three starter playlists.** Bollywood Party Hits, 90s Bollywood Favourites, and 2000s Bollywood Classics work without any setup.
- **Flexible imports.** Add a direct YouTube video or import the first 25 playable songs from a public YouTube playlist. The host can also search YouTube.
- **Basic abuse limits.** Game creation is limited per hashed client IP, and each room limits searches and guest submissions.
- **No database setup or build step.** Game state lives in Durable Object storage, and the Worker serves `public/` directly.

## Architecture

| Piece | Responsibility |
| --- | --- |
| `src/index.js` | Worker entry point: creates games, routes room APIs, serves static assets with security headers, and enforces HTTP methods. |
| `GameRoom` (`src/game-room.js`) | One Durable Object per room. Stores queue and playback state, authenticates hosts, tracks per-room limits, broadcasts state, and expires idle rooms with alarms. |
| `RateLimiter` (`src/rate-limiter.js`) | Shared Durable Object that limits game creation using a hashed client IP; raw addresses are not stored. |
| `src/lib/game-state.js` | Pure state transitions for play, reveal, next, queue edits, and starter playlists. |
| `src/lib/youtube.js` | YouTube URL parsing, oEmbed metadata, public-page search, and playlist import. No YouTube API key is required. |
| `public/` | Home, host controller, TV display, and guest pages. The TV uses the YouTube IFrame API for playback. |

Hosts authenticate with a bearer token over HTTP and an `AUTH` message over WebSockets. The server stores only a SHA-256 hash of the token, and state updates are broadcast only to authenticated host and TV sockets.

## Development

Requirements: Node.js 22 or newer and npm.

```bash
npm install
npm run dev
```

Open `http://localhost:8787`. Wrangler runs the Worker, assets, and Durable Objects locally, so no Cloudflare account is needed for local play.

```bash
npm test        # Node test runner
npm run check   # Syntax checks plus a Wrangler deploy dry run
```

Pull requests run the required **Test** job from `.github/workflows/ci.yml`, which installs with `npm ci` and runs both commands without Cloudflare credentials. `main` is protected: changes go through pull requests, the Test check must pass, conversations must be resolved, and force-pushes and branch deletion are blocked. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow.

## Deployment

Merges to `main` deploy through `.github/workflows/deploy.yml` using the project's local `wrangler` dependency and Cloudflare credentials from repository secrets.

### One-time Cloudflare setup

1. Create a Cloudflare account and note your **Account ID** from the Workers & Pages dashboard.
2. Create an API token from the **Edit Cloudflare Workers** template. Confirm it is scoped to the correct account and can deploy Workers with Durable Objects. If you use custom policies instead, include Durable Objects deployment access.
3. Add these repository secrets under **Settings → Secrets and variables → Actions**:
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_API_TOKEN`

   Never commit either value.
4. Merge a pull request to `main` and watch the **Actions** tab. The live app is:

   [guess-bollywood-song-game.widgetlabs.workers.dev](https://guess-bollywood-song-game.widgetlabs.workers.dev)

For a manual deploy, authenticate with `npx wrangler login` and run `npm run deploy`.

### Forks

Worker names are unique within a Cloudflare account. If `guess-bollywood-song-game` is taken, change `"name"` in `wrangler.jsonc`. This changes the `workers.dev` URL and creates a separate Worker with empty game data; existing rooms are not migrated.

## Quotas and caveats

- **Free-tier limits apply.** The app is intended for small parties. Cloudflare Workers and Durable Objects have request, duration, and storage quotas, so heavy or large games can hit limits. Check current Cloudflare limits and upgrade if you expect frequent use.
- **YouTube parsing is unofficial.** Search and playlist import read public YouTube pages rather than using an official API. YouTube can change those pages, block requests, or rate-limit them without notice. Direct video links use oEmbed metadata and are the most reliable fallback. Playlist imports are capped at 25 songs; the queue is capped at 100.
- **No media is hosted.** Playback uses YouTube embeds. Song and video rights remain with their respective owners, and guests are responsible for the links they submit.
- **No real party data in the repository.** `queue-data.json` is intentionally ignored by Git. Never commit real guest names, private queues, host resume links, or secrets; use fictional sample data.

## Contributing

Bug reports and feature requests are welcome through [GitHub Issues](https://github.com/ashwinlimaye/guess-bollywood-song-game/issues); search existing issues first. For code, fork the repository, create a focused feature branch, and open a pull request against `main`. Add tests, run `npm test` and `npm run check`, and never include real party data, private host links, or secrets. Direct pushes to `main` are not accepted.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and pull request details.

## License

MIT © 2026 Ashwin Limaye. See [LICENSE](LICENSE).
