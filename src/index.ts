#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { StravaClient } from "./strava.js";

const requireEnv = (key: string): string => {
  const v = process.env[key];
  if (!v) {
    console.error(
      `Missing required env var: ${key}. ` +
        `Run the OAuth helper (\`npm run auth\`) and set STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN.`,
    );
    process.exit(1);
  }
  return v;
};

const strava = new StravaClient({
  clientId: requireEnv("STRAVA_CLIENT_ID"),
  clientSecret: requireEnv("STRAVA_CLIENT_SECRET"),
  refreshToken: requireEnv("STRAVA_REFRESH_TOKEN"),
});

const server = new McpServer({ name: "strava-mcp", version: "0.1.0" });

const asText = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

const toEpoch = (v: string | number | undefined): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v === "number") return Math.floor(v);
  const trimmed = v.trim();
  if (trimmed === "") return undefined;
  if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) throw new Error(`Invalid date: ${v}`);
  return Math.floor(ms / 1000);
};

server.tool(
  "get_athlete",
  "Fetch the authenticated athlete's profile (name, location, weight, FTP, preferred units, etc.).",
  {},
  async () => asText(await strava.get("/athlete")),
);

server.tool(
  "get_athlete_stats",
  "Fetch totals for an athlete: recent (4-week), year-to-date, and all-time ride/run/swim distance, count, moving time, and elevation gain.",
  {
    athlete_id: z
      .number()
      .int()
      .optional()
      .describe("Strava athlete id. Defaults to the authenticated athlete."),
  },
  async ({ athlete_id }) => {
    let id = athlete_id;
    if (!id) {
      const me = (await strava.get("/athlete")) as { id: number };
      id = me.id;
    }
    return asText(await strava.get(`/athletes/${id}/stats`));
  },
);

server.tool(
  "get_athlete_zones",
  "Fetch the authenticated athlete's heart rate and power zones.",
  {},
  async () => asText(await strava.get("/athlete/zones")),
);

server.tool(
  "list_activities",
  "List the authenticated athlete's activities, most recent first. Use `before`/`after` to filter by date. Returns summary fields; use `get_activity` for full detail.",
  {
    before: z
      .union([z.string(), z.number()])
      .optional()
      .describe("Only activities before this time. ISO date (e.g. 2025-01-01) or unix epoch seconds."),
    after: z
      .union([z.string(), z.number()])
      .optional()
      .describe("Only activities after this time. ISO date or unix epoch seconds."),
    page: z.number().int().min(1).optional().describe("Page number (1-based)."),
    per_page: z
      .number()
      .int()
      .min(1)
      .max(200)
      .optional()
      .describe("Items per page. Max 200, default 30."),
  },
  async ({ before, after, page, per_page }) =>
    asText(
      await strava.get("/athlete/activities", {
        before: toEpoch(before),
        after: toEpoch(after),
        page,
        per_page,
      }),
    ),
);

server.tool(
  "get_activity",
  "Fetch detailed information about a single activity (splits, gear, description, calories, segment efforts if requested).",
  {
    id: z.number().int().describe("Activity id."),
    include_all_efforts: z
      .boolean()
      .optional()
      .describe("Include segment efforts in the response. Default false."),
  },
  async ({ id, include_all_efforts }) =>
    asText(await strava.get(`/activities/${id}`, { include_all_efforts })),
);

server.tool(
  "get_activity_streams",
  "Fetch time-series streams for an activity: heart rate, power (watts), pace/speed, cadence, GPS, altitude, etc. Returned as an object keyed by stream type.",
  {
    id: z.number().int().describe("Activity id."),
    keys: z
      .array(
        z.enum([
          "time",
          "distance",
          "latlng",
          "altitude",
          "velocity_smooth",
          "heartrate",
          "cadence",
          "watts",
          "temp",
          "moving",
          "grade_smooth",
        ]),
      )
      .optional()
      .describe(
        "Stream types to request. Defaults to a useful core set (time, distance, heartrate, watts, velocity_smooth, altitude, cadence, latlng).",
      ),
    resolution: z
      .enum(["low", "medium", "high"])
      .optional()
      .describe("Sampling resolution. Default is high (full resolution)."),
  },
  async ({ id, keys, resolution }) => {
    const requested =
      keys && keys.length > 0
        ? keys
        : [
            "time",
            "distance",
            "heartrate",
            "watts",
            "velocity_smooth",
            "altitude",
            "cadence",
            "latlng",
          ];
    return asText(
      await strava.get(`/activities/${id}/streams`, {
        keys: requested.join(","),
        key_by_type: true,
        resolution,
      }),
    );
  },
);

server.tool(
  "get_activity_laps",
  "Fetch the laps recorded for an activity.",
  { id: z.number().int().describe("Activity id.") },
  async ({ id }) => asText(await strava.get(`/activities/${id}/laps`)),
);

server.tool(
  "get_activity_zones",
  "Fetch heart rate / power time-in-zone breakdown for an activity (Strava Summit / premium data may be required for some fields).",
  { id: z.number().int().describe("Activity id.") },
  async ({ id }) => asText(await strava.get(`/activities/${id}/zones`)),
);

const transport = new StdioServerTransport();
await server.connect(transport);
