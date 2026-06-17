import { env } from "@/lib/env";
import { encryptedFileStore } from "./encrypted-file-store";
import { kmsSecretStore } from "./kms-store";

/**
 * SecretStore — credentials (App Passwords, OAuth refresh tokens, model API
 * keys) live here, never in the database. `connections.secretRef` is a key.
 *
 * Local default: AES-256-GCM encrypted file. SaaS (M8): per-tenant KMS
 * envelope-encryption rows. The interface is identical so callers don't change.
 */
export interface SecretStore {
  get(ref: string): Promise<string | null>;
  set(ref: string, value: string): Promise<void>;
  delete(ref: string): Promise<void>;
}

export function getSecretStore(): SecretStore {
  return env.SECRETS_BACKEND === "kms" ? kmsSecretStore : encryptedFileStore;
}

/** Stable ref for a connection's credentials. */
export function connectionSecretRef(connectionId: string): string {
  return `connection:${connectionId}`;
}
