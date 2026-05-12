#!/usr/bin/env node
import http from "node:http";
import crypto from "node:crypto";
import { URL } from "node:url";

const CLIENT_ID = process.env.STRAVA_CLIENT_ID;
const CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET;
const PORT = Number(process.env.STRAVA_AUTH_PORT ?? 8722);
const SCOPE = "read,activity:read_all,profile:read_all";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "Missing STRAVA_CLIENT_ID or STRAVA_CLIENT_SECRET in env. " +
      "Set them (or source a .env) before running this script.",
  );
  process.exit(1);
}

const redirectUri = `http://localhost:${PORT}/callback`;
const state = crypto.randomBytes(16).toString("hex");

const authUrl = new URL("https://www.strava.com/oauth/authorize");
authUrl.searchParams.set("client_id", CLIENT_ID);
authUrl.searchParams.set("redirect_uri", redirectUri);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("scope", SCOPE);
authUrl.searchParams.set("state", state);
authUrl.searchParams.set("approval_prompt", "auto");

console.log("\nStrava OAuth helper");
console.log("-------------------");
console.log("1. Ensure your Strava API app's 'Authorization Callback Domain' is set to: localhost");
console.log("   (Edit at https://www.strava.com/settings/api)");
console.log("2. Open this URL in your browser and approve the requested scopes:\n");
console.log("   " + authUrl.toString() + "\n");
console.log(`Listening on ${redirectUri} for the callback...`);

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string; lastname?: string };
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (reqUrl.pathname !== "/callback") {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found.");
    return;
  }

  const error = reqUrl.searchParams.get("error");
  if (error) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end(`Authorization denied: ${error}`);
    console.error(`\nAuthorization denied: ${error}`);
    server.close();
    process.exit(1);
  }

  const returnedState = reqUrl.searchParams.get("state");
  if (returnedState !== state) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("State mismatch.");
    console.error("\nState mismatch — aborting (possible CSRF).");
    server.close();
    process.exit(1);
  }

  const code = reqUrl.searchParams.get("code");
  if (!code) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Missing authorization code.");
    return;
  }

  try {
    const tokenRes = await fetch("https://www.strava.com/api/v3/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) {
      const body = await tokenRes.text();
      throw new Error(`Token exchange failed (${tokenRes.status}): ${body}`);
    }
    const tokens = (await tokenRes.json()) as TokenResponse;

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><meta charset=utf-8><title>Strava authorized</title>" +
        "<h1>Strava authorization complete.</h1>" +
        "<p>You can close this tab and return to your terminal.</p>",
    );

    const name = tokens.athlete
      ? `${tokens.athlete.firstname ?? ""} ${tokens.athlete.lastname ?? ""}`.trim()
      : "";
    console.log("\nAuthorization complete.");
    if (name) console.log(`Athlete: ${name} (id ${tokens.athlete?.id})`);
    console.log("\nAdd this to your env (e.g. .env or your MCP client config):\n");
    console.log(`STRAVA_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    console.log(
      "The access token will be refreshed automatically at runtime; " +
        "only the refresh token needs to be persisted.",
    );

    setTimeout(() => {
      server.close();
      process.exit(0);
    }, 250);
  } catch (e) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Token exchange failed.");
    console.error("\n" + (e instanceof Error ? e.message : String(e)));
    server.close();
    process.exit(1);
  }
});

server.listen(PORT);
