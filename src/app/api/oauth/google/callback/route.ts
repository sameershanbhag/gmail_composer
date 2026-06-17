import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import {
  clientFromRefreshToken,
  exchangeCodeForTokens,
  getGoogleEmail,
  GMAIL_SCOPES,
} from "@/lib/email/google-oauth";
import { connectionSecretRef, getSecretStore } from "@/lib/secrets/store";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

function back(origin: string, status: string) {
  return NextResponse.redirect(
    new URL(`/settings?oauth=${encodeURIComponent(status)}`, origin),
  );
}

async function GETHandler(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error) return back(url.origin, error);
  if (!code) return back(url.origin, "missing_code");

  try {
    const tokens = await exchangeCodeForTokens(code);
    if (!tokens.refresh_token) {
      return back(url.origin, "no_refresh_token");
    }
    const client = clientFromRefreshToken(tokens.refresh_token);
    const email = (await getGoogleEmail(client)) ?? "unknown";

    const existing = await repo.findConnectionByEmail(email);
    const id = existing?.id ?? nanoid();
    const secretRef = connectionSecretRef(id);
    await getSecretStore().set(
      secretRef,
      JSON.stringify({ refreshToken: tokens.refresh_token }),
    );

    if (existing) {
      await repo.updateConnection(id, {
        provider: "gmail",
        method: "oauth",
        secretRef,
        providerConfig: { scopes: GMAIL_SCOPES },
        status: "active",
      });
    } else {
      await repo.insertConnection({
        id,
        provider: "gmail",
        method: "oauth",
        emailAddress: email,
        secretRef,
        providerConfig: { scopes: GMAIL_SCOPES },
      });
    }
    return back(url.origin, "connected");
  } catch (err) {
    return back(url.origin, (err as Error).message);
  }
}

export const GET = withTenantRoute(GETHandler);
