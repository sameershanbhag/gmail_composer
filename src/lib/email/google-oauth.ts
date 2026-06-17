import { google } from "googleapis";
import { env } from "@/lib/env";

/** Least-privilege Gmail scopes for the full-access (OAuth) path. */
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.labels",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.settings.basic",
  "https://www.googleapis.com/auth/userinfo.email",
];

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export function oauthClient() {
  return new google.auth.OAuth2(
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    env.GOOGLE_OAUTH_REDIRECT_URI,
  );
}

export type GoogleClient = ReturnType<typeof oauthClient>;

export function googleAuthUrl(state?: string): string {
  return oauthClient().generateAuthUrl({
    access_type: "offline", // get a refresh token
    prompt: "consent",
    scope: GMAIL_SCOPES,
    state,
  });
}

export async function exchangeCodeForTokens(code: string) {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  return tokens;
}

export function clientFromRefreshToken(refreshToken: string): GoogleClient {
  const client = oauthClient();
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

export async function getGoogleEmail(
  client: GoogleClient,
): Promise<string | undefined> {
  const oauth2 = google.oauth2({ version: "v2", auth: client });
  const { data } = await oauth2.userinfo.get();
  return data.email ?? undefined;
}
