# Guess Song Game

[![CI](https://github.com/ashwinlimaye/guess-song-game/actions/workflows/ci.yml/badge.svg)](https://github.com/ashwinlimaye/guess-song-game/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A no-accounts party game for guessing Bollywood songs from short YouTube clips. One person hosts, a shared screen plays the clips, and guests add songs from their own phones. Rooms are temporary, isolated by a six-character code, and expire after an hour of inactivity.

**Try it live:** [guess-song-game.widgetlabs.workers.dev](https://guess-song-game.widgetlabs.workers.dev)

## How to play

1. Open the app and **Create Game**. Save the private host link from the **Setup** tab — it is the only way to recover host control, and there are no accounts.
2. Tap the **Cast** icon in the host header (or **Setup → Open TV link / QR**) and open the TV display on the screen everyone will watch. On the TV screen, tap **Enable Audio & Ready TV**; the host status then shows **TV Ready**. See [Getting the game on a TV](#getting-the-game-on-a-tv) for device-specific options.
3. On the **Playlist** tab, search YouTube, pick a starter playlist, or paste a link under **Advanced — add by link**. Playlist imports take the first 25 playable videos.
4. Share the guest link or QR code. Guests can search and submit songs, but cannot control playback or reveal answers.
5. Use **Play snippet**, **Play again**, **Reveal**, **Stop**, and **Next song** from the host controller. Snippets can be set from 3 to 30 seconds.

> **Security note:** The guest link is public write access — anyone with it can see the game name and submit songs, subject to rate limits. The private host resume link grants full control of the room, so never share it with guests. There is no host-token recovery. This app is for casual party games, not sensitive information.

## Features

- **Room-isolated games.** Each code has its own Durable Object holding the queue, playback state, and submissions.
- **Live host, TV, and guest views.** Host and TV stay in sync over WebSockets; guests submit from a phone-friendly page. No framework or build step.
- **Private host resume link.** The token lives in the URL fragment and is stored on the server only as a SHA-256 hash.
- **Automatic cleanup.** Idle rooms expire after about an hour, closing sockets and deleting stored state.
- **Three starter playlists.** Bollywood Party Hits, 90s Bollywood Favourites, and 2000s Bollywood Classics work with no setup.
- **Flexible imports.** Search YouTube, add a direct video, or import up to 25 playable songs from a public playlist. No YouTube API key is required.
- **Basic abuse limits.** Game creation is limited per hashed client IP; each room limits searches and guest submissions.
- **Optional Google Cast.** A public receiver ID enables one-tap casting from Chrome on desktop and Android. Every device can use the TV link instead.

## Getting the game on a TV

| Device | What works |
| --- | --- |
| Desktop Chrome, Chrome on Android | With `CAST_APP_ID` configured, the header Cast icon starts a session on a Chromecast. You can also open the TV display in a tab and use the browser's own Cast menu. |
| iPhone or iPad | Google does not ship a Cast **web** sender SDK for iOS, so a web page cannot start a Chromecast session there. The header button opens the TV link/QR sheet instead: open that link in a TV browser, or use **Control Center → Screen Mirroring** to send the TV display to an Apple TV or AirPlay-compatible TV. Both the host and guest views work normally in Mobile Safari. |
| Laptop connected to a TV | Use **Open TV display on this device**, then cast that tab with the browser menu or mirror the screen. |

The TV link and QR flow is the reliable path everywhere because the TV page is an ordinary web page — no Cast SDK required. Casting has not been validated on physical Chromecast hardware, so treat it as optional.

On iOS, Safari may require you to be signed into YouTube with cross-site tracking allowed before an embedded video plays, and you may need to tap the video once after the host starts a song. The TV page detects iOS and keeps the song cued while you do that, instead of reporting a failure.

## Architecture

| Piece | Responsibility |
| --- | --- |
| `src/index.js` | Worker entry point: creates games, routes room APIs, serves static assets with security headers, and enforces HTTP methods. |
| `GameRoom` (`src/game-room.js`) | One Durable Object per room. Stores queue and playback state, authenticates hosts, tracks per-room limits, broadcasts state, and expires idle rooms with alarms. |
| `RateLimiter` (`src/rate-limiter.js`) | Shared Durable Object that limits game creation using a hashed client IP; raw addresses are not stored. |
| `src/lib/game-state.js` | Pure state transitions for play, reveal, next, queue edits, and starter playlists. |
| `src/lib/youtube.js` | YouTube URL parsing, oEmbed metadata, public-page search, and playlist import. |
| `public/` | Plain HTML/CSS/browser JavaScript for the home, host, TV, guest, and Cast receiver views. The TV uses the YouTube IFrame API for playback. |

Hosts authenticate with a bearer token over HTTP and an `AUTH` message over WebSockets. The server stores only a hash of the token, and state updates go only to authenticated host and TV sockets.

## Development

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm run dev
```

Open `http://localhost:8787`. Wrangler runs the Worker, assets, and Durable Objects locally, so no Cloudflare account is needed.

```bash
npm test        # Node test runner
npm run check   # Syntax checks plus a Wrangler deploy dry run
```

Pull requests run the required **Test** job from `.github/workflows/ci.yml`, which installs with `npm ci` and runs both commands without Cloudflare credentials.

## Deployment

Merges to `main` deploy through `.github/workflows/deploy.yml` **when that workflow is enabled**. It is currently disabled in this repository; maintainers publish either by re-enabling the workflow or with a manual `npm run deploy` using local Wrangler authentication. Do not run `npm run deploy` unless you intend to change production.

One-time Cloudflare setup for the workflow:

1. Create a Cloudflare account and note the **Account ID** from the Workers & Pages dashboard.
2. Create an API token from the **Edit Cloudflare Workers** template, scoped to the right account and allowed to deploy Workers with Durable Objects.
3. Add repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` under **Settings → Secrets and variables → Actions**. Never commit either value.
4. Enable the workflow and merge a pull request to `main`. The live app is [guess-song-game.widgetlabs.workers.dev](https://guess-song-game.widgetlabs.workers.dev).

For a manual deploy, authenticate with `npx wrangler login` and run `npm run deploy`.

### Forks

Worker names are unique within a Cloudflare account. If `guess-song-game` is taken, change `"name"` in `wrangler.jsonc`. This changes the `workers.dev` URL and creates a separate Worker with empty game data; existing rooms are not migrated. `CAST_APP_ID` is a public receiver identifier, not a secret; remove it to disable one-tap Casting and use the TV link only.

## Quotas and caveats

- **Free-tier limits apply.** The app is intended for small parties; Workers and Durable Objects have request, duration, and storage quotas.
- **YouTube parsing is unofficial.** Search and playlist import read public YouTube pages rather than an official API. YouTube can change those pages, block requests, or rate-limit them without notice. Direct video links use oEmbed metadata and are the most reliable fallback. Playlist imports are capped at 25 songs; the queue is capped at 100.
- **No media is hosted.** Playback uses YouTube embeds, and some uploads disable embedding. Song and video rights remain with their owners; guests are responsible for the links they submit.
- **Safari embeds can be temperamental.** Mobile Safari may block embedded YouTube playback unless you are signed into YouTube with cross-site tracking allowed. A tap inside the video is sometimes needed to start sound; the TV page handles that case on iOS.
- **No real party data in the repository.** `queue-data.json` is ignored by Git. Never commit real guest names, private queues, host resume links, or secrets; use fictional sample data.

## Contributing

Bug reports and feature requests are welcome through [GitHub Issues](https://github.com/ashwinlimaye/guess-song-game/issues); search existing issues first. For code, fork the repository, create a focused feature branch, and open a pull request against `main`. Add tests, run `npm test` and `npm run check`, and never include real party data, private host links, or secrets. Direct pushes to `main` are not accepted.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow.

## License

MIT © 2026 Ashwin Limaye. See [LICENSE](LICENSE).
