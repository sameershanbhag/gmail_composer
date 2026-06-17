import { NextResponse } from "next/server";
import {
  googleAuthUrl,
  isGoogleOAuthConfigured,
} from "@/lib/email/google-oauth";

export const runtime = "nodejs";

export async function GET() {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google OAuth isn't configured. Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET to .env.local (or just use the App Password connection).",
      },
      { status: 400 },
    );
  }
  return NextResponse.redirect(googleAuthUrl());
}
