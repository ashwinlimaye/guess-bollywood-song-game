# Contributing

Thanks for helping improve Guess Song Game. Try the [live app](https://guess-song-game.widgetlabs.workers.dev) before you start.

## Feature requests and bug reports

Search [existing issues](https://github.com/ashwinlimaye/guess-song-game/issues) first, then open a GitHub Issue if you need a new one. Describe the problem or use case, what you expected, and anything useful for reproducing a bug.

Never include private host resume links, API tokens, secrets, real guest names, or real party queues in an issue, screenshot, or pull request. Redact them first. For security-sensitive reports, do not open a public issue with exploit details.

## Development setup

Requires Node.js 22 or newer.

1. Fork the repository on GitHub.
2. Clone your fork and create a feature branch:

   ```bash
   git clone https://github.com/<your-username>/guess-song-game.git
   cd guess-song-game
   git switch -c feature/short-description
   ```

3. Install and run locally:

   ```bash
   npm install
   npm run dev
   ```

4. Open `http://localhost:8787`. Wrangler runs the Worker, assets, and Durable Objects locally, so no Cloudflare account is needed.

## Tests

Run both commands before opening or updating a pull request:

```bash
npm test
npm run check
```

- `npm test` runs the Node test suite.
- `npm run check` performs syntax checks and a Wrangler deploy dry run.

The required **Test** job in `.github/workflows/ci.yml` runs `npm ci`, `npm test`, and `npm run check` on every pull request without Cloudflare secrets. Add or update tests for behavior changes, and add a regression test when fixing a bug.

## Pull requests

1. Keep the change small and focused on one problem or feature.
2. Push your branch to your fork and open a pull request against `main`.
3. Explain the problem, the approach, and how you tested it.
4. Make sure the required **Test** check passes and resolve any review conversations.

Direct pushes to `main` are not accepted. Pull requests must pass the required **Test** check and have resolved conversations before they land. You do not need Cloudflare credentials to contribute.

## YouTube changes

YouTube search and playlist import rely on parsing public YouTube pages. Changes to `src/lib/youtube.js` should include tests for accepted and rejected URL shapes, plus playlist parsing where practical. Preserve direct video links as the fallback when search or playlist parsing fails, and do not introduce a YouTube API key requirement without discussion.

## Data and privacy

Do not commit real personal queue data, guest names, private party links, API tokens, or `.dev.vars` files. `queue-data.json` is intentionally ignored; use fictional sample data in tests and examples. Never paste a private host resume link into a public issue or pull request.

## Deployment

Publishing is a maintainer-only step. `.github/workflows/deploy.yml` deploys `main` when enabled, using repository secrets; it is currently disabled, so maintainers also publish with `npm run deploy` after local Wrangler login. Contributors do not need Cloudflare credentials. See the README for one-time account and secret setup.
