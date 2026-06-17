import { z } from "zod";

/**
 * Validated environment. Nothing here is required to boot the UI — connections
 * and provider settings are configured from the app's Settings screens too.
 * These values act as defaults / dev convenience.
 */
const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  // App
  APP_ENCRYPTION_KEY: z.string().min(16).optional(),
  DATABASE_URL: z.string().default("file:./data/mailroom.db"),

  // Email access — IMAP/SMTP (App Password path)
  GMAIL_IMAP_USER: z.string().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),
  GMAIL_IMAP_HOST: z.string().default("imap.gmail.com"),
  GMAIL_IMAP_PORT: z.coerce.number().int().default(993),
  GMAIL_SMTP_HOST: z.string().default("smtp.gmail.com"),
  GMAIL_SMTP_PORT: z.coerce.number().int().default(465),

  // Email access — Gmail API (OAuth path)
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
  GOOGLE_OAUTH_REDIRECT_URI: z
    .string()
    .default("http://localhost:3000/api/oauth/google/callback"),

  // Model providers — local (default, $0)
  LOCAL_AI_BASE_URL: z.string().default("http://localhost:11434/v1"),
  LOCAL_AI_MODEL: z.string().default("qwen2.5:7b-instruct"),
  LOCAL_AI_EMBED_MODEL: z.string().default("nomic-embed-text"),

  // Model providers — cloud (BYO key, optional)
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),

  // SaaS seams (M8) — all default to the local-first single-user behavior.
  DB_DRIVER: z.enum(["libsql", "neon"]).default("libsql"),
  AUTH_MODE: z.enum(["local", "auth", "clerk"]).default("local"),
  JOB_RUNNER: z.enum(["local", "workflow"]).default("local"),
  SECRETS_BACKEND: z.enum(["file", "kms"]).default("file"),
});

export type Env = z.infer<typeof EnvSchema>;

export const env: Env = EnvSchema.parse(process.env);
