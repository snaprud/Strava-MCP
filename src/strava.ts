const STRAVA_API = "https://www.strava.com/api/v3";
const TOKEN_URL = "https://www.strava.com/api/v3/oauth/token";

export interface StravaClientOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in: number;
  token_type: string;
}

export class StravaClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private refreshToken: string;
  private accessToken: string | null = null;
  private expiresAt = 0;
  private pendingRefresh: Promise<string> | null = null;

  constructor(opts: StravaClientOptions) {
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.refreshToken = opts.refreshToken;
  }

  private async refresh(): Promise<string> {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: "refresh_token",
        refresh_token: this.refreshToken,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Strava token refresh failed (${res.status}): ${body}`);
    }
    const data = (await res.json()) as TokenResponse;
    this.accessToken = data.access_token;
    this.expiresAt = data.expires_at;
    if (data.refresh_token && data.refresh_token !== this.refreshToken) {
      this.refreshToken = data.refresh_token;
    }
    return this.accessToken;
  }

  private async ensureToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.accessToken && this.expiresAt - 60 > now) return this.accessToken;
    if (!this.pendingRefresh) {
      this.pendingRefresh = this.refresh().finally(() => {
        this.pendingRefresh = null;
      });
    }
    return this.pendingRefresh;
  }

  async get(
    path: string,
    params?: Record<string, string | number | boolean | undefined | null>,
  ): Promise<unknown> {
    const url = new URL(`${STRAVA_API}${path}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    const token = await this.ensureToken();
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Strava GET ${path} failed (${res.status}): ${body}`);
    }
    return res.json();
  }
}
