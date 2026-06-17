import { nanoid } from "nanoid";
import { env } from "@/lib/env";
import {
  connectionSecretRef,
  getSecretStore,
} from "@/lib/secrets/store";
import * as repo from "@/lib/db/repo";
import type { Connection } from "@/lib/db/schema";
import type { EmailProvider } from "./types";
import { ImapSmtpProvider, type ImapSmtpConfig } from "./imap-adapter";
import { GmailApiProvider } from "./gmail-adapter";
import { clientFromRefreshToken } from "./google-oauth";

type StoredImapCreds = ImapSmtpConfig;
interface StoredOAuthCreds {
  refreshToken: string;
}

/** Create an EmailProvider for a stored connection (loads creds from SecretStore). */
export async function connectionToProvider(
  conn: Connection,
): Promise<EmailProvider> {
  const raw = await getSecretStore().get(conn.secretRef);
  if (!raw) {
    throw new Error(`No stored credentials for connection ${conn.id}`);
  }
  const data = JSON.parse(raw);
  if (conn.provider === "gmail" || conn.method === "oauth") {
    const creds = data as StoredOAuthCreds;
    return new GmailApiProvider(clientFromRefreshToken(creds.refreshToken));
  }
  return new ImapSmtpProvider(data as StoredImapCreds);
}

/**
 * Local-first convenience: if GMAIL_IMAP_USER + GMAIL_APP_PASSWORD are set and no
 * matching connection exists, create one (creds → SecretStore). Returns the
 * connection, or null if env creds are not configured.
 */
export async function bootstrapConnectionFromEnv(): Promise<Connection | null> {
  // In multi-user mode each tenant connects their own mailbox from the UI;
  // the env mailbox is only for single-user/self-host.
  if (env.AUTH_MODE !== "local") return null;
  if (!env.GMAIL_IMAP_USER || !env.GMAIL_APP_PASSWORD) return null;

  const existing = await repo.findConnectionByEmail(env.GMAIL_IMAP_USER);
  if (existing) return existing;

  const id = nanoid();
  const secretRef = connectionSecretRef(id);
  const creds: StoredImapCreds = {
    user: env.GMAIL_IMAP_USER,
    pass: env.GMAIL_APP_PASSWORD,
    imapHost: env.GMAIL_IMAP_HOST,
    imapPort: env.GMAIL_IMAP_PORT,
    smtpHost: env.GMAIL_SMTP_HOST,
    smtpPort: env.GMAIL_SMTP_PORT,
  };
  await getSecretStore().set(secretRef, JSON.stringify(creds));

  return repo.insertConnection({
    id,
    provider: "imap",
    method: "app_password",
    emailAddress: env.GMAIL_IMAP_USER,
    secretRef,
    providerConfig: {
      host: env.GMAIL_IMAP_HOST,
      port: env.GMAIL_IMAP_PORT,
      smtpHost: env.GMAIL_SMTP_HOST,
      smtpPort: env.GMAIL_SMTP_PORT,
    },
  });
}
