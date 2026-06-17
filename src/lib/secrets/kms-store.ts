import type { SecretStore } from "./store";

/**
 * Per-tenant KMS envelope-encryption secret store (M8 Track B). Plan (.design/
 * M8-PLAN.md §5): random 256-bit DEK seals plaintext via AES-256-GCM; the DEK
 * is wrapped by a per-tenant KMS CMK (GenerateDataKey) with
 * EncryptionContext={tenantId,ref} as the cryptographic isolation anchor;
 * ciphertext + wrappedDek stored in a `secrets` table; Vercel→KMS via OIDC
 * (no static AWS keys). Stubbed until SECRETS_BACKEND=kms is provisioned.
 */
function notWired(): never {
  throw new Error(
    "SECRETS_BACKEND=kms requires KMS envelope encryption (M8 Track B) — not yet wired.",
  );
}

export const kmsSecretStore: SecretStore = {
  async get() {
    return notWired();
  },
  async set() {
    return notWired();
  },
  async delete() {
    return notWired();
  },
};
