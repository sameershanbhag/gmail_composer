import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { env } from "@/lib/env";
import * as repo from "@/lib/db/repo";
import { connectionSecretRef, getSecretStore } from "@/lib/secrets/store";
import { createImapSmtpProvider } from "@/lib/email/imap-adapter";

export const runtime = "nodejs";

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    appPassword?: string;
  };
  const email = body.email?.trim().toLowerCase();
  const appPassword = body.appPassword?.replace(/\s+/g, "");
  if (!email || !appPassword) {
    return NextResponse.json(
      { error: "Gmail address and app password are required." },
      { status: 400 },
    );
  }

  const creds = {
    user: email,
    pass: appPassword,
    imapHost: env.GMAIL_IMAP_HOST,
    imapPort: env.GMAIL_IMAP_PORT,
    smtpHost: env.GMAIL_SMTP_HOST,
    smtpPort: env.GMAIL_SMTP_PORT,
  };

  // Verify before storing.
  const provider = createImapSmtpProvider(creds);
  const v = await provider.verify();
  await provider.close();
  if (!v.ok) {
    return NextResponse.json(
      {
        error:
          "Couldn't connect — check the app password. (2-Step Verification must be on, then create an App Password.)",
        detail: v.detail,
      },
      { status: 400 },
    );
  }

  const existing = await repo.findConnectionByEmail(email);
  const id = existing?.id ?? nanoid();
  const secretRef = connectionSecretRef(id);
  await getSecretStore().set(secretRef, JSON.stringify(creds));

  if (existing) {
    await repo.updateConnection(id, {
      provider: "imap",
      method: "app_password",
      secretRef,
      status: "active",
    });
  } else {
    await repo.insertConnection({
      id,
      provider: "imap",
      method: "app_password",
      emailAddress: email,
      secretRef,
      providerConfig: {
        host: env.GMAIL_IMAP_HOST,
        port: env.GMAIL_IMAP_PORT,
        smtpHost: env.GMAIL_SMTP_HOST,
        smtpPort: env.GMAIL_SMTP_PORT,
      },
    });
  }
  return NextResponse.json({ ok: true, email });
}

export const POST = withTenantRoute(POSTHandler);
