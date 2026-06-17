import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import type { SecretStore } from "./store";

const FILE = path.resolve("./data/secrets.enc");
const ALGO = "aes-256-gcm";
const KDF_SALT = "mailroom.secrets.v1";

type Entry = { iv: string; tag: string; data: string };
type Vault = Record<string, Entry>;

function deriveKey(): Buffer {
  const secret = env.APP_ENCRYPTION_KEY;
  if (!secret) {
    throw new Error(
      "APP_ENCRYPTION_KEY is not set — it is required to store credentials securely. " +
        "Generate one with:  openssl rand -base64 48",
    );
  }
  return crypto.scryptSync(secret, KDF_SALT, 32);
}

async function readVault(): Promise<Vault> {
  try {
    const raw = await fs.readFile(FILE, "utf8");
    return JSON.parse(raw) as Vault;
  } catch {
    return {};
  }
}

async function writeVault(vault: Vault): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(vault), { mode: 0o600 });
}

export const encryptedFileStore: SecretStore = {
  async get(ref) {
    const vault = await readVault();
    const entry = vault[ref];
    if (!entry) return null;
    const decipher = crypto.createDecipheriv(
      ALGO,
      deriveKey(),
      Buffer.from(entry.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
    const out = Buffer.concat([
      decipher.update(Buffer.from(entry.data, "base64")),
      decipher.final(),
    ]);
    return out.toString("utf8");
  },

  async set(ref, value) {
    const vault = await readVault();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGO, deriveKey(), iv);
    const data = Buffer.concat([
      cipher.update(Buffer.from(value, "utf8")),
      cipher.final(),
    ]);
    vault[ref] = {
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64"),
    };
    await writeVault(vault);
  },

  async delete(ref) {
    const vault = await readVault();
    delete vault[ref];
    await writeVault(vault);
  },
};
