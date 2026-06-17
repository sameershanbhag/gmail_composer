I'll synthesize all the design sections and verification verdicts into one cohesive architecture document. The most critical correction to incorporate is the Claude Max verdict, which fundamentally invalidates the OAuth-token approach for the Agent SDK. Let me produce the implementation-ready plan.

# gmail_composer — Architecture & Build Plan

A local-first AI Gmail organizer (Next.js 16 · TypeScript · AI SDK v6 · shadcn/ui · Drizzle) with a clean path to multi-tenant SaaS. Safety-first: **suggest-only** (never mutate Gmail without explicit approval), **never hard-delete**, and **users choose their connection method** (no forced Google Cloud project).

---

## 0. Verification Corrections Applied (read first)

This plan is built on verified ground. Three claims from the design inputs were independently checked; one **failed** and forced a redesign of the Claude Max path.

| Claim | Verdict | What changed in this plan |
|---|---|---|
| Use a Claude Pro/Max **subscription + `claude setup-token` OAuth token** with the **Agent SDK** for personal email classification, permitted by ToS. | ❌ **DOES NOT HOLD (high confidence)** | **Removed as a supported path.** Per Anthropic's Legal & Compliance docs (updated 2026-02-19), routing requests through Free/Pro/Max plan credentials via the Agent SDK is **not permitted and violates the Consumer ToS**. `claude setup-token` tokens are scoped to **Claude Code interactive**, not the Agent SDK. Agent SDK requires an **API key from the Claude Console**, and subscription Agent SDK usage (from 2026-06-15) draws a **separate metered monthly credit** — it is *not* "no per-token cost." The `claude-max` provider branch is **retained in the interface as a stub that throws**, and the documented default second-tier provider is now **Claude via API key (BYOK / AI Gateway)**, not a subscription OAuth token. See §3.3. |
| List/apply/remove labels and archive Gmail over **IMAP with only an App Password** (no OAuth project); labels map to IMAP folders. | ✅ **HOLDS (high confidence)** | Kept as the **default recommended** connection path, with verified caveats surfaced in the UI: requires **2-Step Verification**; label↔folder mapping is **not 1:1** (one message appears in multiple "folders"); "archive" = remove `\Inbox` label (no dedicated IMAP archive verb); Workspace admins can disable App Passwords. |
| Classify ~8000 emails on a **local 7B model** via header heuristics + grouping + subject/snippet-only batched labeling, in reasonable time. | ✅ **HOLDS (medium confidence)** | Kept as the pipeline design. Corrected framing: this is a **background/batch job, not interactive** — ~15–60 min on Apple Silicon/mid GPU, <30 min on a 4090, but **hours to overnight on CPU-only/low-RAM**. Feasibility degrades on **person-heavy inboxes** where grouping yields little. Mitigations baked in: constrained/enum output, `OLLAMA_NUM_PARALLEL`, Q4_K_M, and an accuracy caveat that subject+snippet omits body/thread context. |

---

## 1. Architecture Overview + Data Flow

### 1.1 Shape

A **single-process Next.js 16 (App Router) monolith** running locally against **SQLite** (`better-sqlite3`/`libsql`), designed to lift to **Vercel + Neon Postgres** later with driver/runner/secret swaps only — no schema or UI changes. Route handlers sit over a service layer in `src/lib`; everything talks to three swappable interfaces:

- `EmailProvider` — Gmail API (OAuth) **or** IMAP/SMTP (App Password). §2
- `ModelProvider` — local Ollama/LM Studio first; Claude (BYOK/Gateway) second; cloud optional. §3
- `SecretStore` — OS keychain (keytar) → encrypted-file fallback → KMS envelope (SaaS). §8/§12

### 1.2 End-to-end data flow

```
Onboarding ─ choose connection ─┐
                                v
 [EmailProvider]  fetch metadata (headers + snippet, NEVER bodies for triage)
                                │  → cache into `messages`
                                v
 [Job Runner] creates a `runs` row, streams progress (SSE + poll fallback)
                                │
                                v
 Classification Pipeline (§4):
   Stage A heuristics ── auto-bucket (no LLM) ─────────────┐
   Stage B group by sender-domain + subject template       │
   Stage C batched LLM labeling on group representatives    │
   Stage D confidence scoring                               │
   Stage E review routing (important / low-conf)            │
                                │                            │
                                v                            v
                    write `suggestions` (status=pending) ────┘
                                │
                                v
 Review UI (§11): grouped by category → per-row / bulk approve|reject
                                │  (suggest-only gate)
                                v
 POST /api/suggestions/apply → [EmailProvider] applyLabel / archive / markRead
                                │   (idempotent, NEVER hard-delete; trash only)
                                v
            suggestions.status = applied | failed(errorText)
```

**Cross-cutting invariants:**
- **Suggest-only:** the pipeline only ever writes *proposed* labels + confidence. Gmail is mutated **only** through the explicit `apply` action after human approval.
- **Never hard-delete:** "delete" maps to **Trash** (reversible). Permanent delete/expunge is never invoked by automation.
- **Idempotent & resumable:** `runs.cursor` persists after every batch; applying a label twice is a no-op; a content-hash cache means re-runs never re-pay for unchanged mail.
- **Bodies never leave for triage:** classification sends only From + Subject + snippet + a few headers.

---

## 2. Email Access Layer

Two interchangeable adapters behind one `EmailProvider` interface. The user **chooses** at onboarding (satisfies the no-forced-OAuth constraint). A `capabilities` descriptor is the single source of truth for both **runtime feature gating** and **onboarding UI copy**.

- **Adapter A — Gmail API / OAuth2** (`googleapis@^160`): full-featured, but forces a Google Cloud project + consent screen.
- **Adapter B — IMAP + SMTP / App Password** (`imapflow@^1.4` + `nodemailer@^7`): low-friction (only 2-Step Verification), but cannot do real-time push, history-based incremental sync, batch modify, or server-side filters. **Default recommendation.**

Pin: `imapflow@^1.4`, `nodemailer@^7`, `googleapis@^160`, `mailparser@^3`. Confirm exact `googleapis` major in the lockfile at install (it publishes very frequently).

### 2.1 Capability Matrix — A (Gmail API / OAuth2) vs B (IMAP + SMTP / App Password)

| Capability | A: Gmail API (OAuth2, `googleapis`) | B: IMAP + SMTP (App Password, `imapflow`/`nodemailer`) |
|---|---|---|
| **Read message** | Full. `users.messages.get` (`full`/`raw`/`metadata`); `attachments.get`. | Full. `fetch`/`fetchOne` with `{ source, bodyStructure, envelope, headers }`; `download()`. |
| **Search / query** | Full Gmail search via `messages.list q=`. Server-ranked. | IMAP `SEARCH`, **or** Gmail raw via `X-GM-RAW` (`search({ gmailRaw })`). Per-folder; use **All Mail** for global. |
| **List labels** | Full. id, name, type, nesting, color, visibility, counts. | Partial. `list()` enumerates folders=labels; **no** color/visibility/counts; nesting only as `/`-delimited names. |
| **Apply label** | Full. `messages.modify addLabelIds`; multi-label in one call. | Emulated, non-destructive. `messageFlagsAdd(range, ['Label'], { useLabels:true })` → `STORE +X-GM-LABELS`. |
| **Remove label** | Full. `messages.modify removeLabelIds`. | Emulated. `messageFlagsRemove(..., { useLabels:true })` → `STORE -X-GM-LABELS`; removes one label, leaves rest. |
| **Archive (remove from INBOX)** | Full. `modify removeLabelIds:['INBOX']`. | Yes. `messageFlagsRemove(uid, ['\\Inbox'], { useLabels:true })`, **or** `messageMove(uid,'[Gmail]/All Mail')`. *No dedicated IMAP archive verb (verified).* |
| **Mark read / unread** | Full. `UNREAD` label add/remove. | Full (native). `\\Seen` add/remove. |
| **Move to Trash** | Full. `messages.trash`/`untrash` (reversible); `delete`=permanent (avoid). | Yes. `messageMove(uid,'[Gmail]/Trash')`. **Never** auto-expunge. |
| **Send mail** | Full. `messages.send` (raw RFC822, base64url); threads via `threadId`. | Full. SMTP `smtp.gmail.com:465`/`587`. Gmail auto-saves to Sent. |
| **Create draft** | Full. `users.drafts.*` lifecycle. | Append-only. `append('[Gmail]/Drafts', rawMime, ['\\Draft'])`; editing re-appends (dedupe risk). |
| **Real-time push / watch** | Full. `users.watch` → Pub/Sub; baseline `historyId`; expires ≤7 days, must renew. | **No push.** IMAP `IDLE` = near-real-time, single-folder, long-lived connection only. |
| **Batch modify** | Full. `batchModify` (≤1000 ids/call). | Partial. STORE over UID ranges = one round-trip, but **no** cross-folder/mixed-op atomic batch. |
| **History / incremental sync** | Full. `history.list` with `startHistoryId`. | **No history API.** Emulate via `UIDVALIDITY`+`UIDNEXT`+`CONDSTORE`/`HIGHESTMODSEQ` polling; coarser, more bandwidth. |
| **Server-side filter creation** | Full. `users.settings.filters.*`. | **Not supported.** Filtering is client-side only. |
| **Rate limits / quotas** | Per-project: 1.2M units/min/user; 250 units/user/sec; method unit costs (send=100, get/list/modify=5, history=2). | No unit quota, but ~2.5 GB/day download, ~500 MB/day upload, **~15 concurrent IMAP connections**, SMTP ~500 recipients/day. Aggressive polling → throttling/lockout. |

**Adapter B label specifics (verified caveats):** labels map to IMAP folders but **not 1:1** — a message with N labels appears in N "folders" (same message, looks like duplicates). Treat **`[Gmail]/All Mail`** as the canonical store. System labels arrive as tokens (`\\Inbox`, `\\Important`, `\\Starred`, `\\Sent`, `\\Draft`, `\\Spam`, `\\Trash`) that must be mapped explicitly to user-facing names. `X-GM-LABELS` excludes the *current* folder's own label, so reconstruct the full set by combining the open mailbox + returned labels.

### 2.2 Auth prerequisites

**Adapter B (IMAP, low-friction):** (1) Google account; (2) **2-Step Verification MUST be on** (App Passwords hidden otherwise — detect and explain, or onboarding stalls); (3) generate 16-char App Password at `myaccount.google.com/apppasswords`. No GCP, no consent screen, no token refresh. "Less Secure Apps" was removed (May 2025); App Password is the only password path. **Workspace admins can disable App Passwords org-wide → those users must use Adapter A.**

**Adapter A (OAuth, full):** (1) create GCP project; (2) enable Gmail API; (3) configure OAuth consent screen (sensitive Gmail scopes require Google verification/security assessment to serve non-test users in Production — a real release blocker); (4) create OAuth client (ID+secret), register redirect URI. Store the **refresh token encrypted** in the SecretStore. Minimal least-privilege scope set: `gmail.modify` + `gmail.labels` + `gmail.compose` + `gmail.settings.basic`.

### 2.3 `EmailProvider` interface

```typescript
export type MessageId = string;   // Gmail message id  | IMAP `${mailbox}:${uidValidity}:${uid}` or X-GM-MSGID
export type LabelId   = string;   // Gmail labelId     | IMAP folder path / X-GM-LABELS token
export type ThreadId  = string;
export type ProviderKind = 'gmail-api' | 'imap-smtp';

/** Single source of truth for runtime gating AND onboarding UI copy. */
export interface ProviderCapabilities {
  kind: ProviderKind;
  realtimePush: boolean;           // A:true (Pub/Sub)        B:false
  idleNearRealtime: boolean;       // A:false                 B:true (single-folder IDLE)
  historyIncrementalSync: boolean; // A:true (historyId)      B:false (CONDSTORE polling)
  batchModify: boolean;            // A:true (≤1000)          B:false (UID sets only)
  serverSideFilters: boolean;      // A:true                  B:false
  drafts: 'full' | 'append-only';  // A:'full'                B:'append-only'
  labelColors: boolean;            // A:true                  B:false
  nestedLabels: 'metadata' | 'path-only';
  permanentDelete: boolean;        // never invoked by automation regardless
  searchSyntax: 'gmail' | 'gmail-raw-imap';
  maxBatchModifyIds: number;       // A:1000  B:1
}

export interface EmailMessage {
  id: MessageId; threadId?: ThreadId; labelIds: LabelId[];
  from: string; to: string[]; cc?: string[]; subject: string;
  date: string; snippet?: string; unread: boolean; hasAttachments: boolean;
  raw?: Buffer; html?: string; text?: string;
}
export interface EmailLabel {
  id: LabelId; name: string; type: 'system' | 'user';
  parentPath?: string;                              // path-only on IMAP
  color?: { background: string; text: string };     // undefined on IMAP
  unreadCount?: number; totalCount?: number;        // undefined on IMAP
}
export interface ListOptions   { labelId?: LabelId; pageToken?: string; maxResults?: number; }
export interface SearchOptions  { query: string; labelId?: LabelId; pageToken?: string; maxResults?: number; }
export interface ListResult     { messages: EmailMessage[]; nextPageToken?: string; }
export interface OutgoingMessage {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string; text?: string; html?: string;
  inReplyTo?: string; threadId?: ThreadId;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
}

export interface EmailProvider {
  readonly capabilities: ProviderCapabilities;

  listMessages(opts: ListOptions): Promise<ListResult>;
  getMessage(id: MessageId, opts?: { format?: 'full' | 'metadata' | 'raw' }): Promise<EmailMessage>;
  search(opts: SearchOptions): Promise<ListResult>;

  listLabels(): Promise<EmailLabel[]>;
  applyLabel(id: MessageId, labelId: LabelId): Promise<void>;   // A:addLabelIds | B:+X-GM-LABELS
  removeLabel(id: MessageId, labelId: LabelId): Promise<void>;  // A:removeLabelIds | B:-X-GM-LABELS

  archive(id: MessageId): Promise<void>;                 // A:remove INBOX | B:remove \\Inbox / move to All Mail
  markRead(id: MessageId, read: boolean): Promise<void>;
  trash(id: MessageId): Promise<void>;                   // reversible; NEVER permanent-delete

  sendMessage(msg: OutgoingMessage): Promise<{ id: MessageId; threadId?: ThreadId }>;
  createDraft(msg: OutgoingMessage): Promise<{ id: MessageId }>;

  // Capability-gated — present only on Adapter A; throw UnsupportedOperationError on B.
  watch?(handler: (changeCursor: string) => void): Promise<{ stop(): Promise<void> }>;
  historySince?(startHistoryId: string): Promise<{ changes: EmailMessage[]; historyId: string }>;
  batchModify?(ids: MessageId[], add: LabelId[], remove: LabelId[]): Promise<void>;
  createFilter?(criteria: Record<string, unknown>, actions: Record<string, unknown>): Promise<{ id: string }>;
}

export class UnsupportedOperationError extends Error {
  constructor(public op: string, public kind: ProviderKind) {
    super(`Operation "${op}" is not supported by the ${kind} connection.`);
  }
}
```

UI **must** check `provider.capabilities.*` before invoking gated methods; degrade gracefully (IDLE for near-real-time, CONDSTORE polling for sync). The exact IMAP-limitations note shown at onboarding lives in §11.

---

## 3. Model Provider Layer

Provider-agnostic layer on **AI SDK v6**, local models first, single `classify(messages, schema)` entry point. v6 deprecates `generateObject`/`streamObject`; structured output uses `generateText` + `Output.object({ schema })`, hidden behind the interface so a v5 fallback is a one-file change.

**Install (verified June 2026):**
```bash
pnpm add ai@beta zod                       # core (v6 beta); Zod v3.23.8+ or v4 OK
pnpm add @ai-sdk/openai-compatible         # local: one path for Ollama AND LM Studio
pnpm add ollama-ai-provider-v2             # optional: native Ollama grammar/format + embeddings
pnpm add @ai-sdk/openai @ai-sdk/anthropic @ai-sdk/google   # cloud (optional)
# AI Gateway is the default global provider in v6 — no separate install
```

### 3.1 Local wiring (Ollama + LM Studio)

Endpoints: **Ollama** `http://localhost:11434/v1`, **LM Studio** `http://localhost:1234/v1` (dummy API key required by the SDK). Default path uses `createOpenAICompatible` with `supportsStructuredOutputs: true`; optional upgrade uses `ollama-ai-provider-v2`'s native `format`/grammar (most reliable JSON on small models). **Always** Zod-validate with one retry + JSON-mode fallback — local schema support varies by model/version.

### 3.2 `ModelProvider` interface + settings

```typescript
export type ProviderKind = 'local' | 'claude' | 'cloud';   // 'claude' = API-key/Gateway (NOT subscription)
export interface ClassifyOptions { temperature?: number; maxOutputTokens?: number; signal?: AbortSignal; }
export interface EmbedResult { embeddings: number[][]; model: string; dimensions: number; }

export interface ModelProvider {
  readonly kind: ProviderKind;
  readonly id: string;
  classify<T>(messages: ModelMessage[], schema: z.ZodType<T>, opts?: ClassifyOptions):
    Promise<{ value: T; usage?: { inputTokens?: number; outputTokens?: number } }>;
  embed?(texts: string[], opts?: { signal?: AbortSignal }): Promise<EmbedResult>;
  healthCheck(): Promise<{ ok: boolean; detail?: string }>;
}
```

Shared `AiSdkProvider` implements `classify` via `generateText({ model, output: Output.object({ schema }), temperature: 0, maxOutputTokens: 512 })` and `embed` via `embedMany`. A factory selects by `kind`.

**Per-connection settings (Zod):** `id`, `label`, `kind`, `enabled`, `priority` (lower=preferred; local=0), `baseURL`, `apiKey`, `classificationModel`, `embeddingModel`, `embeddingDimensions` (768 nomic / 1024 mxbai-bge), `structuredOutput` (`json_schema|json_mode|native_format`), `concurrency` (default 2), `embeddingBatchSize` (default 32), `requestTimeoutMs`, `useGateway`. App-level `ModelSettings` keeps **classification and embedding connections independent** (`classificationConnectionId` / `embeddingConnectionId`). `superRefine`: local requires `baseURL`; cloud BYOK requires `apiKey` unless `useGateway`.

**Defaults (local-first):** classification `qwen2.5:7b-instruct` (fallback `llama3.2:3b` / `gemma2:2b` on low RAM); embeddings `nomic-embed-text` @ 768. LM Studio uses `text-embedding-nomic-embed-text-v1.5`.

### 3.3 Second tier: Claude via API key (corrected) + cloud

> **Correction applied.** The original design proposed Claude **Pro/Max subscription + `claude setup-token` OAuth + Agent SDK**. Verification (high confidence) shows this **violates Anthropic's Consumer ToS** (Legal & Compliance docs, updated 2026-02-19): plan credentials cannot be routed through the Agent SDK; `setup-token` is Claude-Code-only; and from 2026-06-15 subscription Agent SDK draws a **separate metered credit** (not free). **Therefore the supported Claude path is API key (BYOK) or via the AI Gateway**, billed per token through the Claude Console — the same `cloud`/`claude` branch as any other provider.

- **`claude` / `cloud` branch:** `@ai-sdk/anthropic` with a user-provided **Console API key**, or an AI Gateway `provider/model` string (e.g. `anthropic/claude-sonnet-4.5`) with `providerOptions.gateway.models` for failover. Both flow through `AiSdkProvider`; nothing else in the app changes.
- **`claude-max` subscription stub:** retained in the type union for forward-compat but ships as a **provider that throws** `'claude subscription path is not permitted via Agent SDK — use an API key'`, so the app boots local-first and no code accidentally relies on the prohibited path.

Cost framing (BYOK Claude): at Sonnet rates a truncated email costs ~$0.005; thousands/month is affordable, but it **is** a real per-token cost — local remains the recommended default for an 8k backfill.

### 3.4 Local throughput knobs
Concurrency is the #1 knob (default 2 for classify; raise only with `OLLAMA_NUM_PARALLEL` + VRAM headroom, noting parallelism multiplies KV-cache RAM). Truncate aggressively (strip quotes/signatures/HTML; keep subject+sender+first ~1–2 KB). Cap output (256–512 tokens). Prefer constrained decoding (Q4_K_M sweet spot for 7B). Keep models warm (`keep_alive`), pre-warm via `healthCheck`. Separate embedding vs classification budgets. Hash (sender+subject+truncated-body) → cache. Expect ~10–30 tok/s on a 7B (M-series); plan backfills as **resumable background jobs**, not synchronous UI calls.

---

## 4. Classification Pipeline (suggest-only)

Rule-first, LLM-second. Resolve the majority with zero-cost heuristics, collapse near-duplicate bulk into groups labeled once, send only headers/snippet to the model in batches, score confidence, route uncertain/important mail to human review. Embeddings+clustering is **deferred** (optional fallback for the ambiguous tail only) — header grouping captures ~90% of the dedup benefit for far less complexity.

```
8000 unread
  └─[A] Header heuristic pre-filter (no LLM) ──→ ~55-70% auto-bucketed
  └─[B] Group by sender-domain + subject template ──→ ~300-800 unique reps
  └─[C] Batched LLM labeling (N reps/call, headers+snippet only)
  └─[D] Confidence scoring (heuristic ⊕ LLM self-rating ⊕ group homogeneity)
  └─[E] Route: high-conf → suggest;  low-conf / important → review queue
                                 ↓ (all results)
                  suggestions(status=pending)  → human approves → apply
```

**Stage A — heuristics (no LLM).** Fetch only metadata: `List-Unsubscribe, List-Id, Precedence, Auto-Submitted, From, Subject, Reply-To, Return-Path` + Gmail category labels + snippet. **≥2 agreeing bulk signals → auto-label (conf ≥0.9), skip LLM.** Exactly 1 weak signal → tentative, still send to LLM via grouping. 0 signals or known human contact → always route to LLM and bias toward review.

**Stage B — grouping.** `group_key = sha1(normalized_sender_domain | subject_template)` where the subject template replaces volatile tokens (digits→`#`, dates→`<DATE>`, amounts→`<AMT>`, ids→`<ID>`, strip `Re:`/`Fwd:`). One representative per group → LLM; **fan label out to all members.** A snippet-overlap homogeneity check splits loose groups so one rep can't mislabel outliers.

**Stage C — batched LLM (headers+snippet only, NO bodies).** Strict JSON array, one object per item, `N=10` to start (tune to 15–20). Reusable byte-identical system prompt (KV-cache prefix reuse), **temperature 0 + fixed seed**, **constrained/JSON-mode (enum-restricted) output** (the verified key to fast, parseable, cacheable results). Validate array length == N; retry missing indices individually. Pass the heuristic's tentative label as a `hint`.

**Stage D — confidence.** `score = 0.4·heuristic_strength + 0.4·llm_confidence + 0.2·group_homogeneity` (renormalize if a signal is absent). Agreement → clamp up (≥0.85); disagreement → cap 0.5 + flag review. **Important-override:** if LLM `important=true`, sender is a known human, or snippet matches action keywords (`invoice due`, `password`, `verify`, `interview`, `expires`, `urgent`) → **force to review regardless of score**. Thresholds: `≥0.80` & not important → auto-suggest; `0.50–0.80` → review; `<0.50` → review (top priority). Tune on a hand-labeled ~100-email sample.

**Stage E — review queue.** Rows show From, Subject, snippet, suggested label + confidence + one-line reason, **group size** ("applies to 47 similar"). Actions: Approve (optionally whole group), Override, Skip. Approvals feed back into the known-sender map and tighten heuristics. **Nothing is moved/archived/trashed automatically.**

**Idempotency / caching (SQLite).** Layer 1 per-message keyed by `feature_hash = sha256(from_domain+role_part+subject_template+normalized_snippet[:200]+signal_set)`; rows store `{label, confidence, important, source('heuristic'|'llm'|'human'), model_id, prompt_version}`. Re-runs skip unchanged rows; **human decisions are sticky.** Layer 2 per-group inherits an approved label with no LLM call. Bump `prompt_version`/`model_id` for controlled partial recompute. A run-ledger makes runs resumable.

**Estimate (verified, medium confidence — frame as a background job).** Funnel: 8000 → ~5,200 heuristic-resolved → ~2,800 → ~500 reps. At N=10 → ~50 LLM calls (~73k in / ~30k out tokens). Wall-clock: **~12–25 min** on Apple Silicon/mid GPU; **<30 min** on a 4090; **hours to overnight on CPU-only/low-RAM** (forced `NUM_PARALLEL=1`). Worst case (person-heavy inbox, grouping yields little) → most emails hit the LLM and the slow end applies. Accuracy caveat: subject+snippet omits body/thread context → some loss on ambiguous/threaded mail; the important-override + review queue is the safety net.

---

## 5. Default Category Taxonomy

Small (10 labels) for reliable local classification. Mapped to Gmail labels nested under a `Triage/` parent (non-destructive, easy to undo).

| Label | Definition | Default disposition |
|---|---|---|
| **Marketing** | Promotional/sales; usually `List-Unsubscribe` + Gmail `PROMOTIONS`. | High-volume auto-resolvable |
| **Newsletter** | Subscribed editorial/digests, mailing lists (`List-Id`). | Auto-resolvable |
| **Notifications** | Automated app/service alerts (GitHub, Jira, CI). | Auto-resolvable |
| **Social** | Social-network notifications. Gmail `SOCIAL`. | Auto-resolvable |
| **Transactional** | Receipts, orders, shipping, invoices, statements. Often `Auto-Submitted`. | Auto-resolvable |
| **Updates** | Account/policy/security status changes. | May need attention |
| **Personal** | Human-written, non-work. | **Always → review** |
| **Work** | Human/job-related needing action. | **Always → review** |
| **Spam** | Unsolicited junk/phishing (distinct from opted-in Marketing). | Review then trash (never hard-delete) |
| **Other** | Doesn't fit cleanly; forces a review look. | **Always → review** |

---

## 6. Exhaustive Use-Case Catalog (42)

Format: **trigger → action** (`Matcher` = cheapest viable). Grouped into 7 themes.

### Cleanup
1. **Junk/promo detection** — `List-Unsubscribe` + low open rate → label `Junk`, suggest unsubscribe. *(header+stats)*
2. **One-click unsubscribe** — user clicks on labeled thread → `List-Unsubscribe-Post` (RFC 8058)/mailto, confirm, archive. *(header)*
3. **Bulk-delete old promotions** — Promotions older than N days, unread → **trash** in batch (never hard-delete). *(header+age)*
4. **Auto-archive read newsletters** — newsletter + read + >3d → remove `INBOX`. *(sender+state)*
5. **Dedupe near-identical mail** — same `Message-ID` root / near-identical body+subject → keep newest, trash rest. *(regex+hash)*
6. **Stale thread cleanup** — no activity >90d, not starred → archive + label `Stale`. *(age+state)*
7. **Large-attachment sweep** — attachment >X MB, older than N days → notify/archive. *(header size)*
8. **Notification-noise muting** — repeated low-value no-reply → auto-archive on arrival, label `Muted`. *(sender)*
9. **Empty-trash/spam scheduler** — periodic → empty Trash/Spam older than retention window. *(scheduled)*

### Triage
10. **Needs-reply detection** — inbound question to user, no reply → label `Needs Reply`, optional draft. *(llm)*
11. **Follow-up / no-response** — user sent N days ago, no reply → label `Awaiting Reply`, remind. *(header+sent-state)*
12. **VIP / important-sender** — VIP list / high interaction → star, label `VIP`, notify. *(sender stats)*
13. **Snooze / remind-later** — snooze → remove now, re-surface at T. *(scheduled)*
14. **Priority inbox ranking** — sender importance + semantic urgency → `Priority High/Med/Low`. *(embedding+stats)*
15. **Meeting/scheduling request** — proposes scheduling → label `Scheduling`, extract times. *(llm)*
16. **Deadline / time-sensitive** — "by EOD"/"respond by" → label `Time-Sensitive`, extract deadline. *(llm+regex)*
17. **Cold outreach / sales filter** — unknown sender, sales template → label `Cold Outreach`, skip inbox. *(embedding)*
18. **Internal vs external split** — sender domain == user domain → `Internal` else `External`. *(sender)*

### Extraction
19. **Receipts & invoices** — receipt pattern → extract {vendor,total,currency,date,orderId}, label `Receipts`. *(regex+llm)*
20. **Subscription / recurring-payment tracking** — recurring vendor charge → extract {service,amount,cadence,nextCharge}. *(stats+llm)*
21. **Bills due** — statement → extract {biller,amountDue,dueDate}, calendar reminder. *(llm)*
22. **Travel itineraries** — airline/hotel sender → extract {pnr,segments,dates}, label `Travel`. *(llm)*
23. **Package / shipping tracking** — carrier/tracking pattern → extract {carrier,trackingNo,eta}, label `Shipments`. *(regex+sender)*
24. **Calendar events / ICS** — `.ics`/event → extract event, offer add-to-calendar. *(mime+llm)*
25. **OTP / 2FA codes** — OTP pattern → extract code, copyable notification, auto-expire-archive. *(regex)*
26. **Attachment harvesting** — attachment matches rule → save to folder, label `Has Attachment`. *(mime)*
27. **Contact/info enrichment** — new sender → extract name/title/org from signature. *(llm)*
28. **Order/return status** — order-status → extract {orderId,status}, thread under order. *(regex+llm)*
29. **Tax/financial document detection** — W-2/1099/tax → label `Tax`, extract {docType,year,issuer}. *(regex+llm)*

### Compose
30. **Auto-draft replies** — needs-reply thread → generate context-aware draft, hold for approval. *(llm+draftReply)*
31. **Templated responses** — category match → insert template with variable fills. *(sender/regex+template)*
32. **Summarize-and-reply** — long thread → summarize, draft point-by-point reply. *(llm)*
33. **Smart canned-snippet suggestion** — composing → suggest snippets from history. *(embedding)*
34. **Auto-acknowledge** — "please confirm" → draft short ack. *(llm)*
35. **Tone/translation rewrite** — draft + tone/lang rule → rewrite before send. *(llm)*

### Notifications Grouping
36. **Dev-tool notifications (GitHub/Jira/Linear)** — dev-tool sender → label by tool+repo, digest, skip inbox. *(sender+header)*
37. **Social notifications** — social senders → label `Social`, daily digest. *(sender)*
38. **Security / login alerts** — "new sign-in"/"password changed" → label `Security`, push immediately, **never auto-archive**. *(regex+sender)*
39. **CI/CD & monitoring alerts** — build/deploy sender → group by service, escalate failures. *(sender+regex)*
40. **Calendar/meeting invites grouping** — invite/update/cancel → group under `Calendar`, auto-RSVP per rule. *(header method)*

### Productivity
41. **Job-application tracker** — recruiter/ATS → extract {company,role,stage}, label `Job Search`. *(llm)*
42. **Newsletter digest** — newsletters since last digest → one daily/weekly digest, archive originals. *(embedding+summarize)*

**Cross-cutting actions** (reusable by any plugin, unnumbered): Smart Gmail filter generation (compile deterministic part to a native filter, **Adapter A only**); Sender allow/block lists; Spam reporting (report + block + unsubscribe).

**Meta/Suggestion theme** — the offline `InboxAnalysis` engine that mines history and proposes brand-new plugins (§7.3).

---

## 7. Customization / Plugin (Rule/UseCase) Schema

Every use case — built-in, user-authored, AI-proposed — is one composable `UseCasePlugin`. Uniform execution pipeline: **scope (Gmail query pre-filter) → matcher (with confidence) → confidence gate → approval gate → ordered actions**; `priority` + `stopOnMatch` order plugins relative to each other.

```typescript
export interface UseCasePlugin {
  id: string; version: number; name: string; description: string;
  category: ThemeCategory; enabled: boolean;
  origin: 'builtin' | 'user' | 'proposed' | 'forked';
  forkedFrom?: string;
  status: 'active' | 'draft' | 'proposed' | 'archived';

  scope: Scope;                     // WHICH messages this even looks at (deterministic narrowing)
  matcher: Matcher;                 // DOES this qualify (boolean + confidence)
  actions: Action[];                // WHAT to do, in array order

  confidenceThreshold: number;      // matcher confidence must be >= this
  requiresApproval: boolean;        // DEFAULT true — actions queue for user OK
  approvalMode?: 'per-message' | 'per-batch' | 'auto';

  trigger: Trigger;                 // WHEN to evaluate
  priority: number;                 // lower runs first
  stopOnMatch?: boolean;

  instruction?: string;             // shared NL surface for llm-prompt matcher + llm actions
  metrics?: PluginMetrics; createdAt: string; updatedAt: string;
}

export type ThemeCategory = 'cleanup'|'triage'|'extraction'|'compose'|'notifications'|'productivity';

export interface Scope {
  gmailQuery?: string; labelsAny?: string[]; labelsNone?: string[];
  includeRead?: boolean; includeArchived?: boolean; maxAgeDays?: number;
}

export type Matcher =
  | { type:'header';  config:{ name:string; op:'exists'|'equals'|'contains'|'matches'; value?:string } }
  | { type:'sender';  config:{ addresses?:string[]; domains?:string[]; list?:'vip'|'allow'|'block'|string; minInteractionScore?:number } }
  | { type:'regex';   config:{ field:'subject'|'body'|'from'|'to'|'any'; pattern:string; flags?:string } }
  | { type:'semantic-embedding'; config:{ examples?:string[]; prototype?:string; field:'subject'|'body'|'subject+body'; minCosineSimilarity:number } }
  | { type:'llm-prompt'; config:{ instructionOverride?:string; model?:string; includeThreadContext?:boolean; returnsConfidence:true } }
  | { type:'composite'; config:{ op:'and'|'or'|'not'; children:Matcher[] } };   // composability

export type Action =
  | { type:'applyLabel';  config:{ label:string; createIfMissing?:boolean } }
  | { type:'removeLabel'; config:{ label:string } }     // archive = removeLabel INBOX
  | { type:'archive' } | { type:'trash' }               // trash is reversible; NEVER hard-delete
  | { type:'markRead'; config?:{ read?:boolean } } | { type:'star'; config?:{ star?:boolean } }
  | { type:'snooze'; config:{ until:string | RelativeTime } }
  | { type:'draftReply'; config: DraftReplyConfig }     // saveAsDraft:true => never auto-send
  | { type:'summarize'; config: SummarizeConfig }
  | { type:'extractFields'; config: ExtractConfig }     // JSON-schema → structured output; onExtract chains
  | { type:'notify'; config: NotifyConfig }
  | { type:'createGmailFilter'; config: GmailFilterConfig }  // Adapter A only
  | { type:'unsubscribe'; config?:{ method?:'auto'|'post'|'mailto' } }
  | { type:'moveToCategory'; config:{ category:string } }
  | { type:'webhook'; config:{ url:string; payloadTemplate?:string } };

export type Trigger =
  | { type:'on-arrival' }                  // realtime (Adapter A watch) / IDLE (Adapter B)
  | { type:'scheduled'; cron:string }
  | { type:'manual' }
  | { type:'backfill'; sinceDays:number };
export type RelativeTime = { amount:number; unit:'min'|'hour'|'day'|'week' };
export interface PluginMetrics { evaluated:number; matched:number; approved:number; rejected:number; observedPrecision?:number; }
```

**7.1 Built-ins** ship as immutable `origin:'builtin'` definitions (namespaced `builtin:<slug>`) seeded on first run, plus a thin **per-user overlay** (toggles, `confidenceThreshold`, `requiresApproval`). App updates can bump a built-in `version` and migrate without clobbering overlays. Matcher rule: cheapest matcher first inside a `composite`, LLM only as a fallback branch.

**7.2 Edit / clone.** Non-destructive overlay edits don't fork; any structural change (matcher/actions/scope) forks to a new plugin with fresh `id` + `forkedFrom`. NL authoring: user types an instruction → app compiles a `composite` (sender + llm-prompt) + suggested actions to refine. **Safety:** `requiresApproval` defaults true; destructive actions (`trash`, `unsubscribe`, `createGmailFilter`, `webhook`) stay approval-gated for the first N runs **regardless of the flag**, and earn `approvalMode:'auto'` only after `observedPrecision` crosses a threshold. A **dry-run/simulation** over historical mail is mandatory before any destructive plugin goes active.

**7.3 AI-proposed plugins.** An offline `InboxAnalysis` pass (backfill/nightly) mines sender clusters, subject clusters, recurring patterns, and unhandled high-volume segments, emitting `PluginProposal { plugin(status:'proposed', requiresApproval:true), rationale, evidence, estimatedImpact, confidence }`. Surfaced in a "Suggested rules" tray → **Accept** / **Tune** / **Dismiss**. `PluginMetrics` track real precision; decaying rules get re-flagged.

---

## 8. Drizzle Data Model

All ids are text (uuid/nanoid); timestamps integer epoch ms. `tenantId` is nullable/defaulted locally and becomes **required + the row-scope key** in SaaS. **Secrets are never stored in the DB** — `connections.secretRef` is a key into the `SecretStore`.

| Table | Key columns | Relations / indexes |
|---|---|---|
| **connections** | `id` pk, `tenantId`, `provider`('gmail'\|'imap'), `method`('oauth'\|'app_password'\|'imap_basic'), `emailAddress`, `secretRef`, `providerConfig` json {scopes,host,port,tls,historyId}, `status`, `lastSyncedAt`, ts | has many `messages`,`runs` |
| **messages** | `id` pk (provider msg id), `connectionId` fk, `tenantId`, `threadId`, `fromAddress`, `fromName`, `subject`, `snippet`, `headersJson`, `gmailLabels` json string[], `internalDate`, `receivedAt`, `sizeEstimate`, `classifiedAt`(null until processed), `featureHash` | has many `suggestions`; idx (connectionId,threadId), (tenantId,receivedAt), (classifiedAt), (featureHash) |
| **categories** | `id` pk, `tenantId`, `name`, `description`(feeds prompt), `color`, `gmailLabelId`, `isSystem` | referenced by `rules`,`suggestions` |
| **rules** (use-cases / plugins) | `id` pk, `tenantId`, `name`, `type`('deterministic'\|'ai_use_case'), `conditionsJson`, `promptHint`, `action`('label'\|'archive'\|'trash'\|'mark_read'\|'star'), `categoryId` fk?, `priority`, `enabled`, `origin`, `forkedFrom`, `status`, `requiresApproval` | many-to-one `categories` |
| **suggestions** | `id` pk, `tenantId`, `messageId` fk, `runId` fk, `categoryId` fk?, `suggestedAction`, `source`('rule'\|'ai'\|'heuristic'), `ruleId` fk?, `confidence` real, `reasoning`, `important` bool, `groupKey`, `status`('pending'\|'approved'\|'rejected'\|'applied'\|'failed'), `appliedAt`, `errorText` | belongs to `message`/`run`; idx (status,categoryId),(messageId); **unique (messageId,runId)** |
| **runs** (jobs) | `id` pk, `tenantId`, `connectionId` fk, `type`('import'\|'classify'\|'apply'), `status`('queued'\|'running'\|'paused'\|'completed'\|'failed'\|'cancelled'), `total`, `processed`, `succeeded`, `failed`, `cursor`(pageToken/lastId for resume), `progress` real, `errorText`, `startedAt`/`finishedAt`/`heartbeatAt`, `promptVersion`, `modelId` | has many `suggestions` |
| **settings** | `id`('singleton' local / `tenantId` SaaS), `tenantId`, `defaultModel`, `modelConfig` json {temperature,provider,concurrency,batchSize}, `autoApplyThreshold` real, `scanWindowDays`, `json` | one row |
| **classification_cache** | `featureHash` pk, `groupKey`, `label`, `confidence`, `important`, `source`('heuristic'\|'llm'\|'human'), `modelId`, `promptVersion`, ts | sticky human rows; group-inherit lookups |
| **secrets** *(SaaS only)* | `secretRef` pk, `tenantId`, `ciphertext`, `wrappedDek`, `iv` | envelope encryption; local path uses keychain instead |

**SaaS migration:** add `users`/`tenants`, an FK `tenantId → tenants.id` on every table, and tenant-scope all queries — schema otherwise unchanged. SQLite is single-writer: serialize writes / use WAL/libsql for concurrent import+classify+apply; constraint disappears under Neon.

---

## 9. Next.js 16 File Tree

```
src/
├── app/
│   ├── layout.tsx · page.tsx (→ /connect or /review) · globals.css
│   ├── (onboarding)/connect/page.tsx          # Screen 1: choose OAuth vs IMAP
│   ├── (onboarding)/provider-setup/page.tsx   # Screen 2: creds / OAuth callback landing
│   ├── (app)/layout.tsx                       # shell: sidebar + run-status badge
│   ├── (app)/import/page.tsx                  # Screen 3: import + classify progress
│   ├── (app)/review/page.tsx                  # Screen 4: review dashboard (grouped)
│   ├── (app)/rules/page.tsx                   # Screen 5: rules / use-case manager
│   ├── (app)/settings/page.tsx                # Screen 6: settings
│   └── api/
│       ├── connections/route.ts · [id]/route.ts · [id]/test/route.ts
│       ├── oauth/google/start/route.ts · callback/route.ts
│       ├── import/route.ts · classify/route.ts
│       ├── runs/route.ts · [id]/route.ts · [id]/stream/route.ts · [id]/cancel/route.ts
│       ├── messages/route.ts
│       ├── suggestions/route.ts · bulk/route.ts · apply/route.ts
│       ├── categories/route.ts
│       ├── rules/route.ts · [id]/route.ts
│       └── settings/route.ts
├── components/
│   ├── ui/                                     # shadcn primitives
│   ├── connect/provider-picker.tsx
│   ├── import/progress-panel.tsx              # consumes useRunStream()
│   ├── review/{category-group,suggestion-row,bulk-action-bar,confidence-badge}.tsx
│   ├── rules/rule-editor.tsx
│   └── shell/{sidebar,run-status-badge}.tsx
├── lib/
│   ├── db/{client,schema,relations,migrate}.ts          # dialect switch: better-sqlite3 | libsql | neon
│   ├── email/{adapter,gmail-adapter,imap-adapter,types}.ts
│   ├── providers/{google-oauth,imap-auth,config}.ts
│   ├── classify/{classifier,schema,prompt,batcher,model,heuristics,grouping}.ts
│   ├── rules/{engine,conditions,types}.ts
│   ├── jobs/{runner,progress,registry}.ts · adapters/{local-runner,workflow-runner}.ts
│   ├── secrets/{store,keychain-store,encrypted-file-store,kms-store}.ts
│   ├── auth/session.ts · env.ts
├── hooks/{use-run-stream,use-suggestions}.ts
└── server/actions/{suggestions,rules}.ts
```

---

## 10. Long-Running Job + Streaming Progress (8k emails)

**Decouple the worker from the transport.** The runner does the work and persists progress to `runs` (source of truth); the UI consumes **SSE with a polling fallback** so it survives tab-close, process restart, and dev-proxy buffering.

- `POST /api/classify` → create `runs` row (`status=queued`, `total=8000`), register a cancel handle, kick off the async loop, return `{ runId }` immediately (never block the request on the work).
- `jobs/runner.ts` pulls unclassified messages → `batcher` chunks (~25/batch, concurrency cap ~4) → **rules engine first (free)** → only unmatched go to the local LLM via §4's batched, enum-constrained `classify`. Each result writes a `suggestions` row (status `pending`).
- After **every** batch, `progress.ts` updates `processed/succeeded/failed/cursor/heartbeatAt`. `cursor` makes the run **resumable** after a crash (`POST` resumes from cursor). Persisting after every batch is mandatory or progress is lost.
- `GET /api/runs/[id]/stream` — SSE route handler (`ReadableStream`, `text/event-stream`) tails the run (in-process emitter or re-read `runs`) and emits `{processed,total,succeeded,failed,status}`. `useRunStream` consumes via `EventSource`; on drop/restart it **falls back to polling** `GET /api/runs/[id]` every ~2s. Both paths converge on the table.

**Vercel mapping (no schema/UI change):** swap `local-runner` for `workflow-runner` using **Vercel Workflow (WDK)** — durable, step-per-batch, pause/resume/retries, progress still in `runs`. Simpler alt: a **Cron Job** processing N messages/invocation via `runs.cursor` until `processed===total`, optionally fed by a Queue. On Vercel prefer **polling** the `runs` row (Neon) since the worker isn't in the stream handler's process. Note rate-limit handling, batchModify chunking on apply, and per-suggestion `status='failed'`+`errorText` for partial failures.

---

## 11. Suggest → Bulk-Approve UX

| # | Screen | Purpose | Primary API routes |
|---|---|---|---|
| 1 | **Connect** `/connect` | Pick Gmail OAuth vs IMAP App Password (IMAP card recommended; capabilities drive copy) | `GET /api/connections`, `GET /api/oauth/google/start` |
| 2 | **Provider setup** `/provider-setup` | OAuth callback / enter+verify IMAP creds | `GET /api/oauth/google/callback`, `POST /api/connections`, `POST /api/connections/[id]/test` |
| 3 | **Import / progress** `/import` | Fetch mail, then classify, live progress | `POST /api/import`, `POST /api/classify`, `GET /api/runs/[id]/stream`, `GET /api/runs/[id]`, `POST /api/runs/[id]/cancel` |
| 4 | **Review dashboard** `/review` | Suggestions grouped by category; per-row + bulk approve/reject; then apply | `GET /api/suggestions` (grouped/paged), `POST /api/suggestions/bulk`, `POST /api/suggestions/apply` |
| 5 | **Rules manager** `/rules` | Create deterministic rules + AI use-cases; reorder priority; **dry-run** | `GET/POST /api/rules`, `PATCH/DELETE /api/rules/[id]`, `GET/POST /api/categories` |
| 6 | **Settings** `/settings` | Model/provider, concurrency, scan window, auto-apply threshold, manage connections | `GET/PATCH /api/settings`, `GET /api/connections`, `DELETE /api/connections/[id]` |

**Review flow:** `/api/suggestions` returns suggestions bucketed by `categoryId` with counts + pagination. `bulk` takes `{ids[] | filter, action:'approve'|'reject'}` and flips status. `apply` reads all `approved`, calls the `EmailProvider` (`batchModify` for Gmail / IMAP flag+move for App Password), creates an `apply` run for progress, sets `applied` or `failed`+`errorText`. The bulk-action bar supports **select-all-in-category** and **confidence-threshold selection**. Suggest-only gate: nothing touches Gmail until `apply` runs on approved rows; **trash only, never permanent delete**.

**Exact IMAP-limitations note (Connect screen, under the App Password card):**

> **Quick connect (App Password) — recommended, ~2 minutes.** Requires only that 2-Step Verification is on in your Google account. No Google Cloud setup.
>
> **What's not available on the App Password connection.** This uses Gmail's IMAP/SMTP access. Everything you need to read, search, organize, archive, label, mark as read, trash, send, and save drafts works. A few advanced, automation-only features require the full Gmail (Google Cloud) connection:
> - **Instant push updates** — the app checks on a live connection (near real-time) instead of Google's instant push.
> - **Fast incremental sync** — syncing scans folders rather than using Gmail's change-history feed, so very large mailboxes sync a bit slower.
> - **Server-side filters/rules** — can't create Gmail filters that run on Google's servers (you can still auto-sort inside this app).
> - **Bulk one-shot label changes** and **label colors/icons** are handled locally and may be slower or unavailable.
>
> You can switch to the full **Google Cloud (OAuth) connection** any time to unlock these.

---

## 12. Ordered Build Plan (milestones)

Sequenced to **clean the user's own inbox fastest** — local + App Password + heuristics ship first, before OAuth, plugins, or SaaS.

### Milestone 0 — Skeleton (½ day)
1. Scaffold Next.js 16 (App Router, TS, Tailwind, shadcn/ui); `lib/env.ts` (Zod).
2. Drizzle + `lib/db/client.ts` (better-sqlite3, WAL) + `schema.ts` for **all** §8 tables + `migrate.ts`.
3. App shell: sidebar + run-status badge; `(app)` layout.

### Milestone 1 — Connect & import (fastest path to the user's inbox)
4. `SecretStore`: keytar primary, AES-256-GCM encrypted-file fallback.
5. **IMAP/SMTP adapter** (`imapflow`/`nodemailer`) + `ProviderCapabilities` for `imap-smtp`; `X-GM-LABELS` apply/remove, archive=remove `\Inbox`, trash=move to `[Gmail]/Trash` (never expunge).
6. Connect screen with the IMAP card recommended + exact limitations note (§11); App Password verification + 2SV-disabled detection.
7. `POST /api/import` → `runs` row → metadata-only fetch into `messages` (no bodies). Resumable via `cursor`.

### Milestone 2 — Classification & review (the payoff)
8. Heuristics (Stage A) + grouping (Stage B) in `lib/classify` — pure, no LLM.
9. `ModelProvider` + `AiSdkProvider` + local factory (Ollama default `qwen2.5:7b-instruct`); enum-constrained `classify` + Zod validate/retry.
10. Job runner + SSE stream + `useRunStream` polling fallback; batched LLM labeling (Stage C), confidence (Stage D), review routing (Stage E); `classification_cache`.
11. **Review dashboard**: grouped suggestions, per-row + bulk approve/reject, confidence-threshold + select-all-in-category, group fan-out.
12. `POST /api/suggestions/apply` → IMAP label/archive; `apply` run for progress; partial-failure handling. **At this point the user can fully triage 8k emails.**

### Milestone 3 — Default taxonomy & rules engine
13. Seed the 10-label taxonomy under `Triage/`; categories CRUD.
14. Deterministic rules engine (`engine`/`conditions`) running before the LLM; rules manager UI with priority reorder + **mandatory dry-run** for destructive actions.

### Milestone 4 — Plugins & use-case catalog
15. `UseCasePlugin` runtime (scope→matcher→confidence→approval→actions; `composite` matchers; `priority`/`stopOnMatch`); built-in overlay model.
16. Ship high-value built-ins first (Cleanup #1–4, #8; Triage #10–12; Extraction #19,#25; Notifications #38). `requiresApproval` defaults true; destructive actions gated for first N runs.
17. `InboxAnalysis` → `PluginProposal` "Suggested rules" tray (Accept/Tune/Dismiss); `PluginMetrics`.

### Milestone 5 — Second provider tier (corrected)
18. **Claude via API key (BYOK) / AI Gateway** in the `cloud`/`claude` branch for higher accuracy on the ambiguous tail; **keep the `claude-max` subscription path as a throwing stub** (ToS-prohibited — do not wire it). Optional low-confidence auto-escalation policy.

### Milestone 6 — Gmail API (OAuth) full-features path
19. `google-oauth` flow + `gmail-adapter` (`messages.*`, `batchModify`, `labels.*`); `ProviderCapabilities` for `gmail-api`; encrypted refresh-token storage.
20. Capability-gated features: `watch` (Pub/Sub, 7-day renewal), `historySince`, server-side `createFilter`, native batch apply.

### Milestone 7 — Compose & advanced extraction
21. Compose actions (#30–35) with `saveAsDraft:true` (never auto-send); structured `extractFields` (#19–29) with `onExtract` chains.

### Milestone 8 — SaaS lift (swaps, not rewrites)
22. Add `users`/`tenants` + real session; tenant-scope all queries.
23. Swap DB to **Neon**, runner to **Vercel Workflow/Cron**, secrets to **KMS envelope-encryption** `secrets` table — all behind existing interfaces; per-user BYOK only (no shared subscription credentials, ever). Update OAuth redirect to hosted callback.

---

### Open architectural decisions to resolve before/within these milestones
- **Hosting** (local desktop vs hosted) — sets OAuth redirect (loopback vs hosted) and whether Pub/Sub push is receivable.
- **Vector store** if/when embeddings land (sqlite-vec / pgvector / LanceDB) — fixes `embeddingDimensions` (768 vs 1024).
- **Auto-apply** above a confidence threshold vs always-human-approval (`settings.autoApplyThreshold` is scaffolded but defaults off for safety).
- **`messages` retention** — snippets/headers only (recommended for privacy/disk) vs full bodies.
- **IMAP write scope for non-Gmail** providers (read-only classify vs full apply) if the IMAP path is later generalized beyond Gmail.