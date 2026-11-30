# Home Automation Server

Node.js / TypeScript home automation server supporting **Sonos** discovery & control (HTTP API + Alexa Skills Kit SDK v2), **TP-Link HS100** smart plugs, and **amplifier** control.

## Requirements

- **Node.js 20+** (tested on Node 26; uses native `fetch` and `node:test`)
- Optional MySQL database for persisting per-Echo room & music service preferences

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy [settings.json.sample](settings.json.sample) to `settings.json` and fill in your configuration:

   - `port` / `securePort`: HTTP and optional HTTPS ports (defaults: `5005` / `5006`)
   - `appId`: Alexa Skill ID (validated on incoming `/sonos-alexa` requests when set)
   - `alexaVerifySignature` / `alexaVerifyTimestamp`: Optional booleans (both default to `true`) controlling `ask-sdk-express-adapter` `Signature-256` and timestamp verification
   - `auth`: Optional `{ username, password }` for HTTP Basic Auth on `/`, `/sonos`, `/amp`, and `/hs100`
   - `spotify`: `{ clientId, clientSecret, accountSN }` for Spotify search
   - `db.mysql`: `{ host, user, password, database }` for `alexa_room_service` persistence
   - `ampControl`: Array of `{ host, room }` entries for LAN amplifier control

3. Build and start:

   ```bash
   npm run build
   npm start
   ```

   *(The legacy `node ./bin/www` entrypoint also works and delegates to `dist/bin/www.js`.)*

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run build` | Compile TypeScript (`src/` → `dist/`) |
| `npm run dev` | Watch mode TypeScript compilation (`tsc --watch`) |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Lint `src/` and `test/` with ESLint 9 + `typescript-eslint` |
| `npm test` | Build `dist/` and run the `node:test` suite (`test/sonos-alexa.test.ts`) |
| `npm start` | Start the compiled server (`node ./dist/bin/www.js`) |

## Routes

- `/` — Home dashboard (Pug views)
- `/sonos/*` — Sonos HTTP control API & documentation
- `/sonos-alexa` — Alexa Skills Kit v2 HTTPS webhook (`ask-sdk-core` + `ask-sdk-express-adapter`)
- `/amp/*` — Amplifier web UI & command endpoints
- `/hs100/*` — TP-Link HS100 smart plug discovery & control

## Docker / Production Notes

- Ensure `npm install && npm run build` runs before `npm start`.
- If running behind a reverse proxy, forward the `Signature-256` and `SignatureCertChainUrl` headers unchanged to `/sonos-alexa`.
- Handles `SIGTERM` and `SIGINT` gracefully by closing HTTP/HTTPS servers and the MySQL connection pool before exiting.
