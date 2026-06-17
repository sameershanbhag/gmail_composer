# 📬 Mailroom — AI Gmail Organizer

Free, local-first, **bring-your-own-everything** inbox organizer. Connect your
mailbox, pick any AI model (local or cloud), and it classifies your unread mail,
proposes rules, extracts structured data (receipts, OTP codes, shipments…), and
drafts replies — **suggest-only**: nothing changes in Gmail until you approve it,
and it never hard-deletes.

- 🆓 **Free.** Local models cost $0; cloud models use *your* API key. No SaaS fee.
- 🔒 **Private.** Self-host it; with a local model your mail never leaves your machine.
- 👤 **Single-user or multi-user.** Run it just for yourself (no login), or turn on
  accounts so anyone can sign up — each user fully isolated.
- 📨 **No Google Cloud project required.** Connect with a Gmail **App Password**
  (OAuth is an optional advanced path).

---

## Quick start (self-host, just for you)

```bash
git clone <your-fork> mailroom && cd mailroom
npm install
cp .env.example .env.local        # then edit it (see below)
npm run db:push                   # create the local SQLite database
npm run dev                       # → http://localhost:3000
```

**Minimum `.env.local`:**

```bash
APP_ENCRYPTION_KEY="<run: openssl rand -base64 48>"
DATABASE_URL="file:./data/mailroom.db"

# Your mailbox (App Password — see below)
GMAIL_IMAP_USER="you@gmail.com"
GMAIL_APP_PASSWORD="abcd efgh ijkl mnop"

# A model (local Ollama / LM Studio is free + private)
LOCAL_AI_BASE_URL="http://127.0.0.1:11434/v1"   # LM Studio: http://127.0.0.1:1234/v1
LOCAL_AI_MODEL="qwen2.5:7b-instruct"
```

Open the app → **Scan** → review → approve → apply. Done.

### Get a Gmail App Password (free, no Google Cloud)
1. Turn on **2-Step Verification** on your Google account.
2. Create an App Password at <https://myaccount.google.com/apppasswords>.
3. Paste it as `GMAIL_APP_PASSWORD` (or use the **Connect mailbox** form in Settings).

### Get a model
- **Local (free + private):** install [Ollama](https://ollama.com) → `ollama pull qwen2.5:7b-instruct`. Or [LM Studio](https://lmstudio.ai).
- **Cloud (BYO key):** OpenAI, OpenRouter (Claude + GPT + Llama, one key), or Anthropic — set it in **Settings → Model**. There's a step-by-step "How do I get an API key?" guide right on that page.

> A Claude **Pro/Max subscription** can't power an app (Anthropic ToS) — use a local model (free) or an API key.

---

## Multi-user mode (let others sign up)

Flip one flag to turn the same app into a multi-tenant, login-gated product —
each user brings their own mailbox + API key and only sees their own data:

```bash
AUTH_MODE=auth     # email/password sign-up + login; per-user isolation
```

Restart, and `/sign-up` / `/sign-in` appear; every route and page is scoped to the
signed-in user. No third-party auth service — accounts live in your own database.

---

## Configuration

| Var | Default | What |
|---|---|---|
| `APP_ENCRYPTION_KEY` | — | encrypts stored credentials at rest (required) |
| `DATABASE_URL` | `file:./data/mailroom.db` | libsql/SQLite locally; Neon Postgres for cloud |
| `GMAIL_IMAP_USER` / `GMAIL_APP_PASSWORD` | — | single-user mailbox (multi-user connects in-app) |
| `LOCAL_AI_BASE_URL` / `LOCAL_AI_MODEL` | Ollama / qwen2.5 | default local model |
| `AUTH_MODE` | `local` | `local` (no login) · `auth` (multi-user) |
| `DB_DRIVER` | `libsql` | `libsql` · `neon` (Postgres, for deploy) |
| `JOB_RUNNER` | `local` | `local` (in-process) · `workflow` (Vercel) |
| `SECRETS_BACKEND` | `file` | `file` · `kms` (per-tenant KMS, for deploy) |

`npm run db:push` to create/update the schema · `npm run db:studio` to browse it.

---

## Deploy as a hosted SaaS (optional)

The four `*_DRIVER` / `*_MODE` / `*_BACKEND` / `*_RUNNER` flags above are the seams
for a Vercel deploy (Neon Postgres, durable jobs, KMS secrets). A complete, verified,
step-by-step runbook — including the Gmail restricted-scope (CASA) reality and a
billing model — lives in [`.design/M8-PLAN.md`](.design/M8-PLAN.md).

You don't need any of that to run it free: self-host + App Password + local model
= **$0, no gatekeepers, no verification.**

---

## How it's built

Next.js 16 (App Router) · TypeScript · Vercel AI SDK · Drizzle ORM · shadcn/ui.
Email via `imapflow`/`nodemailer` (App Password) or `googleapis` (OAuth). Background
jobs persist progress to a `runs` table; everything is **suggest-only** and reversible
(labels removable, archive un-archivable, Trash recoverable — never a hard delete).
