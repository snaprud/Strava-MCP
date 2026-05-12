# Strava MCP

A Model Context Protocol server that exposes your Strava training data to Claude (Desktop, Code, or any MCP-compatible client). Lets Claude read your athlete profile and stats, list activities, and pull full activity detail and time-series streams (heart rate, power, pace, GPS, altitude, cadence).

Single-user — designed to run locally against your own Strava account.

## Tools

| Tool | What it returns |
| --- | --- |
| `get_athlete` | Authenticated athlete profile (name, location, weight, FTP, units). |
| `get_athlete_stats` | Recent (4-week), YTD, and all-time totals for ride/run/swim. |
| `get_athlete_zones` | Configured HR and power zones. |
| `list_activities` | Activities, most recent first. Supports `before` / `after` (ISO date or epoch) and pagination. |
| `get_activity` | Detailed activity (splits, gear, calories, optional segment efforts). |
| `get_activity_streams` | Time-series streams (heartrate, watts, velocity, altitude, cadence, latlng, etc.). |
| `get_activity_laps` | Laps recorded for an activity. |
| `get_activity_zones` | Time-in-zone breakdown for an activity. |

## Setup

### 1. Create a Strava API application

1. Go to <https://www.strava.com/settings/api>.
2. Create an app (any name/website is fine).
3. Set **Authorization Callback Domain** to `localhost`.
4. Note your **Client ID** and **Client Secret**.

### 2. Install and build

```bash
npm install
npm run build
```

### 3. Run the OAuth helper to get a refresh token

```bash
STRAVA_CLIENT_ID=... STRAVA_CLIENT_SECRET=... npm run auth
```

The helper prints an authorization URL, listens on `http://localhost:8722/callback`, exchanges the returned code for tokens, and prints a `STRAVA_REFRESH_TOKEN=...` line. Save that value.

The requested scopes are `read,activity:read_all,profile:read_all` — enough to read public + private activities and your full profile.

### 4. Wire it into an MCP client

The server speaks MCP over stdio. Add it to your client's config with the three env vars.

**Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS, `%APPDATA%\Claude\claude_desktop_config.json` on Windows):

```json
{
  "mcpServers": {
    "strava": {
      "command": "node",
      "args": ["/absolute/path/to/Strava-MCP/dist/index.js"],
      "env": {
        "STRAVA_CLIENT_ID": "...",
        "STRAVA_CLIENT_SECRET": "...",
        "STRAVA_REFRESH_TOKEN": "..."
      }
    }
  }
}
```

**Claude Code** — add via `claude mcp add`:

```bash
claude mcp add strava \
  --env STRAVA_CLIENT_ID=... \
  --env STRAVA_CLIENT_SECRET=... \
  --env STRAVA_REFRESH_TOKEN=... \
  -- node /absolute/path/to/Strava-MCP/dist/index.js
```

Restart the client and the `strava` tools become available.

## How tokens work

The refresh token is long-lived. At runtime the server exchanges it for a short-lived access token, caches it in memory, and refreshes it ~60 seconds before expiry. If Strava rotates the refresh token in a response, the new value is kept in memory for the lifetime of the process — copy it back into your config if you see refresh failures after that point.

## Development

```bash
npm run dev      # tsc --watch
npm run build
npm run start    # runs dist/index.js (needs env vars set)
```

## Notes & limits

- All endpoints are read-only.
- Strava rate limits apply (100 requests / 15 min, 1000 / day by default). Errors are surfaced as tool errors with the upstream HTTP status and body.
- The `latlng` stream returns raw GPS points; large activities can produce big payloads. Use `resolution: "low"` for previews.
