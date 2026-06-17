All load-bearing claims verified against the actual codebase: `messages.id` is the raw provider message id (schema.ts:73), `settings` PK defaults to `"singleton"` (schema.ts:268), `classificationCache` PK is `featureHash` (schema.ts:251), the runner uses an in-process `Map` + fire-and-forget (runner.ts:19), the client is libsql/turso, and all four Gmail scopes including the RESTRICTED `gmail.modify` are present. Now I'll write the consolidated plan.

---

# M8 Multi-Tenant SaaS Lift — gmail_composer Implementation Plan

> **Stack:** Next.js 16 (App Router) + Drizzle + AI SDK on Vercel. **Mode:** local-first (single-user, `tenant='local'`) preserved byte-for-byte; SaaS path activated by env flags. **Verified against the live codebase** — every file path and line reference below was confirmed present.

A note up front on what the verification pass changed (full detail in §9): the headline workflow claim — *"the 300s timeout does not kill a Workflow because each step is a separate invocation"* — **does not hold as stated**. Each WDK step **is** an ordinary Vercel Function bounded by `maxDuration`; durability comes from **decomposing** the 8k-email job into many short steps, not from any step being exempt. The plan below is built on the corrected model. Two other claims were softened (Postgres migration is a schema *rewrite*, not a "swap"; Clerk middleware lives in `proxy.ts` on Next.js 16), and are corrected inline.

---

## 1. Architecture Overview: Local-First → Multi-Tenant

### 1.1 The lift in one sentence
Keep every feature and almost every call site intact; introduce a **tenant axis** that is `'local'` today and Clerk-derived in SaaS, then swap four infrastructure seams (DB driver, secret store, job runner, auth) behind env flags so the local build is unchanged and the cloud build is multi-tenant.

### 1.2 The four seams that change (and nothing else)

| Seam | Local (today) | SaaS (M8) | Switch |
|---|---|---|---|
| **Database** | libsql/Turso file (`src/lib/db/client.ts`, `drizzle.config.ts` `dialect:"turso"`) | Neon Postgres (Marketplace) | `DB_DRIVER` |
| **Secret store** | AES-256-GCM file `./data/secrets.enc` (`encrypted-file-store.ts`) | KMS-envelope rows in a `secrets` table | `SECRETS_BACKEND` |
| **Job runner** | in-process `Map` + `void startScan()` (`runner.ts:19,39`) | Vercel Workflow (WDK) durable steps | `JOB_RUNNER` |
| **Auth / tenancy** | none — hard-pinned `'local'` | Clerk (Marketplace) → `tenantId` | `AUTH_MODE` |

Each seam is independently flaggable. A single derived `IS_CLOUD` is convenient but **do not** collapse all four flags into it — they have different rollout timing (you can ship Neon before Clerk, etc.).

### 1.3 What stays the same (the load-bearing invariant)
- **`repo.ts` query *logic*** — every `eq/and/desc/inArray`, `sql\`count(*)\``, `onConflictDoNothing`, `onConflictDoUpdate`, `.returning()`. Verified: this code uses only dialect-agnostic Drizzle APIs and `db.transaction()` appears nowhere, so the Postgres move touches **column declarations only**, not queries.
- **API route shapes** — `{ runId }` responses, `/api/runs/[id]` polling. The UI (`scan-panel.tsx`, `extract-panel.tsx`) is untouched because progress still lands in the `runs` table.
- **`SecretStore` interface** (`get/set/delete`) — byte-for-byte identical; only the factory body changes.
- **The `tenant()` helper** (schema.ts:19) — the schema already ships `tenant_id NOT NULL DEFAULT 'local'` on every table. The data layer is *structurally* ready; the gap is enforcement.
- **Local-first behavior** — with all flags unset, `getTenantId()` returns `'local'`, Clerk middleware is a no-op, `withTenant()` is a passthrough, the file secret store and in-process runner run exactly as today.

### 1.4 The gap (what "structurally ready" doesn't cover)
Three things break the moment `tenant_id` becomes load-bearing, all **verified bugs**:
1. **`messages.id` is the raw provider message id** (schema.ts:73 — `// provider message id`). Two tenants importing the same Gmail message id collide on the PK and the second tenant's row is silently dropped by `onConflictDoNothing`.
2. **`settings.id` defaults to literal `"singleton"`** (schema.ts:268) — one global settings row; every tenant overwrites it.
3. **`classificationCache` PK is `featureHash`** (schema.ts:251) — cache shared across tenants leaks one tenant's labels into another.

These are §2 fixes and must land in the **same migration** that introduces the FKs.

---

## 2. Tenancy & Auth

### 2.1 Data model (Drizzle)

Add `tenants` and `users` to `src/lib/db/schema.ts`. Keep the column shapes identical across SQLite and Postgres so both dialect files (see §3) share the structure:

```ts
// tenants — the row-scope root. 'local' is the seeded default tenant.
export const tenants = sqliteTable("tenants", {
  id: text("id").primaryKey(),                       // 'local' for single-user; nanoid in SaaS
  name: text("name").notNull(),
  clerkOrgId: text("clerk_org_id"),                  // set when tenant === a Clerk Organization
  clerkUserId: text("clerk_user_id"),                // set when tenant === a personal account
  plan: text("plan", { enum: ["local", "free", "pro"] }).notNull().default("free"),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("tenants_clerk_org_idx").on(t.clerkOrgId),
  uniqueIndex("tenants_clerk_user_idx").on(t.clerkUserId),
]);

// users — membership: a person who can access one or more tenants.
export const users = sqliteTable("users", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  email: text("email"),
  role: text("role", { enum: ["owner", "admin", "member"] }).notNull().default("member"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("users_tenant_clerk_idx").on(t.tenantId, t.clerkUserId),
  index("users_clerk_idx").on(t.clerkUserId),
]);
```

Make the existing `tenant()` helper a real FK:
```ts
const tenant = () =>
  text("tenant_id").notNull().default("local")
    .references(() => tenants.id, { onDelete: "cascade" });
```

**The three correctness fixes** (must ship with the FK migration):

| Table | Today | Fix |
|---|---|---|
| `messages` | PK = `id` (raw provider id, schema.ts:73) | Composite PK `(tenant_id, id)`; all FK refs to `messages.id` (suggestions, extractions) must include `tenant_id`. |
| `settings` | PK default `"singleton"` (schema.ts:268) | PK = `tenant_id`; one settings row per tenant. |
| `classification_cache` | PK = `feature_hash` (schema.ts:251) | Composite PK `(tenant_id, feature_hash)`. |

Tenant-prefix the composite uniques so concurrent tenants can't trip each other's `onConflictDoNothing`: `suggestions_message_run_idx → (tenant_id, message_id, run_id)`, `extractions_msg_kind_idx → (tenant_id, message_id, kind)`, `suggestions_status_cat_idx → (tenant_id, status, category_id)`. (`categories_tenant_name_idx` and `messages_received_idx` already include `tenant_id` — keep.)

Seed `local`:
```ts
await db.insert(tenants).values({ id: "local", name: "Local", plan: "local" }).onConflictDoNothing();
```

### 2.2 Request-scoped tenant context

`src/lib/auth/context.ts` — the **one** place that knows how a request becomes a tenant id, via `AsyncLocalStorage` so `repo.ts` reads tenant without threading a parameter:

```ts
import { AsyncLocalStorage } from "node:async_hooks";

export interface TenantCtx { tenantId: string; clerkUserId?: string; role?: "owner" | "admin" | "member"; }
const als = new AsyncLocalStorage<TenantCtx>();
const LOCAL: TenantCtx = { tenantId: "local", role: "owner" };
const isLocal = () => process.env.AUTH_MODE !== "clerk";

export function getTenantId(): string {
  if (isLocal()) return "local";
  const ctx = als.getStore();
  if (!ctx) throw new Error("No tenant context — wrap the entry point in withTenant()");
  return ctx.tenantId;
}
export function runWithTenant<T>(ctx: TenantCtx, fn: () => Promise<T>): Promise<T> {
  return als.run(ctx, fn);
}
```

`src/lib/auth/resolve.ts` — turns a Clerk session into a tenant (SaaS only):

```ts
import { auth } from "@clerk/nextjs/server";
import * as repo from "@/lib/db/repo";
import { runWithTenant, type TenantCtx } from "./context";

export async function resolveTenantCtx(): Promise<TenantCtx> {
  const { userId, orgId, orgRole } = await auth();   // Clerk validates membership server-side
  if (!userId) throw new Error("unauthenticated");
  const tenant = orgId
    ? await repo.tenantForClerkOrg(orgId, userId, orgRole)   // org IS the tenant
    : await repo.tenantForClerkUser(userId);                  // personal account → 1 tenant/user
  return { tenantId: tenant.id, clerkUserId: userId, role: tenant.role };
}

export async function withTenant<T>(fn: () => Promise<T>): Promise<T> {
  if (process.env.AUTH_MODE !== "clerk") return fn();         // local: no Clerk call at all
  return runWithTenant(await resolveTenantCtx(), fn);
}
```

Route usage is one line of wrapping; in local mode it's a passthrough:
```ts
export async function GET(req: Request) {
  return withTenant(async () => NextResponse.json({ rows: await repo.listSuggestions({ /* unchanged */ }) }));
}
```

### 2.3 Clerk integration (native Vercel Marketplace)

**Choice: Clerk over Auth.js** — auto-syncs `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`/`CLERK_SECRET_KEY` into Vercel envs, first-class Organizations that map 1:1 to tenants, server-side org-membership validation on every `auth()`. Auth.js would force you to build org membership, invitations, and the switcher yourself.

**⚠ Next.js 16 correction (verification):** `clerkMiddleware()` must live in **`proxy.ts`**, NOT `middleware.ts` — Next.js 16 renamed the file and named export `middleware → proxy`. Use Clerk Core 3 SDK. Code that places `clerkMiddleware` in `middleware.ts` is wrong on 16.

`src/proxy.ts`:
```ts
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
const isPublic = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/api/oauth/google/callback(.*)"]);
export default clerkMiddleware(async (auth, req) => {
  if (process.env.AUTH_MODE !== "clerk") return;   // local mode: no-op
  if (!isPublic(req)) await auth.protect();
});
export const config = { matcher: ["/((?!_next|.*\\..*).*)", "/(api|trpc)(.*)"] };
```

**⚠ Naming/setup corrections (verification):**
- The "Organization" the Marketplace *provisions* is a Clerk **account/team** org (billing entity), **not** the in-app Organizations *feature* used for tenant row-scoping. They are different things.
- The Organizations **feature is not on by default** — enable it explicitly in the Clerk Dashboard.
- **Quota:** Organizations are free but capped (~100 retained orgs before the B2B add-on; 50k free MAU). Budget the B2B add-on if tenant count grows.
- **Single-user "bypass" is yours to build, and must be explicit:** when no org is active, `orgId` is null/undefined → map that to the default tenant in a *deliberate* branch. Handle authenticated-no-org and unauthenticated (`auth() == null`) as distinct paths so the bypass cannot silently widen row access. **Enforce scoping at the data layer (§2.4), never in middleware alone.**

**Provisioning** (idempotent repo fns, plus a Clerk webhook `organization.created`/`organizationMembership.created` as the primary path; the inline upsert below is the safety net):
```ts
export async function tenantForClerkOrg(orgId: string, clerkUserId: string, role?: string) {
  let [t] = await db.select().from(tenants).where(eq(tenants.clerkOrgId, orgId)).limit(1);
  if (!t) [t] = await db.insert(tenants).values({ id: nanoid(), name: orgId, clerkOrgId: orgId }).returning();
  await db.insert(users).values({ tenantId: t.id, clerkUserId, role: mapRole(role) }).onConflictDoNothing();
  return { id: t.id, role: mapRole(role) };
}
```

### 2.4 `repo.ts` retrofit (change `repo.ts` only)

The mechanical rule, per function:
1. `const tid = getTenantId();` at the top (`const T = () => getTenantId();` helper to cut noise).
2. SELECT/UPDATE/DELETE: add `eq(table.tenantId, tid)` to the WHERE (combine with `and(...)`); also constrain joined tables (defense in depth).
3. INSERT: spread `tenantId: tid` into values and `.map()` row builders.
4. `getSettings`: change `eq(settings.id, "singleton")` → `eq(settings.tenantId, T())`; `upsertSettings` upserts on `tenant_id`.

Example (`listConnections`, repo.ts:87):
```ts
export async function listConnections() {
  return db.select().from(connections).where(eq(connections.tenantId, T())).orderBy(desc(connections.createdAt));
}
```

Apply to **all ~40 functions**: `getConnection`, `getCategoryMap`, `getEnabledRules`, `listRules`, `seedCategories`, `seedRules`, `getSettings`/`upsertSettings`, `getApproved`, `listSuggestions`, `getSuggestionSummary`, `bulkSetStatus`, `getDomainAnalysis`, `proposeRules`, `getCandidateMessages`, `getExtractions`, `saveExtraction`, `saveSuggestions`, `saveMessages`, etc.

**Enforcement (so you can't forget one):**
- A **two-tenant isolation test** that runs every read function under two contexts and asserts no cross-tenant rows leak.
- A **grep gate** in CI: `from(` in repo.ts without a `tenantId` predicate fails the build.

### 2.5 The job-context boundary (critical)

`AsyncLocalStorage` does **not** survive the fire-and-forget boundary (the route's `withTenant` scope ends when the response returns) nor a durable Workflow boundary. Required:
1. `tenantId` is persisted on the `runs` row at enqueue time — once `createRun` is retrofitted it stamps `tenantId: T()` automatically.
2. Inside each job/step, re-establish context from the run row via the **single sanctioned unscoped read**:
```ts
export async function startScan(runId, params) {
  const run = await repo.getRunUnscoped(runId);   // lookup by globally-unique run id
  return runWithTenant({ tenantId: run.tenantId, role: "owner" }, async () => { /* existing body */ });
}
```

### 2.6 OAuth callback caveat
The Google OAuth callback is **public** (it carries Google's `code`, not a Clerk session), so `withTenant` can't resolve a tenant there. **Carry `tenantId` in the OAuth `state` param, signed/validated**, otherwise the callback can't attribute the new connection to a tenant.

---

## 3. Neon DB Swap (libsql/SQLite → Neon Postgres)

### 3.1 Scope correction (verification)
This is **not a pure dialect/driver swap**. `sqliteTable` (`drizzle-orm/sqlite-core`) and `pgTable` (`drizzle-orm/pg-core`) are different, type-incompatible modules — **`schema.ts` must be re-authored table-by-table**. What *does* hold: **`repo.ts` and all route/job query code survive unchanged**, because (verified) it uses only dialect-agnostic builders and no `db.transaction()`.

### 3.2 The danger list (silent corruption if done naively)

| Concern | SQLite today | Postgres fix | Why |
|---|---|---|---|
| **Boolean** | `integer(mode:"boolean")` | `boolean()` | `eq(rules.enabled, true)` keeps working; keeping `integer()` leaks 0/1 to the UI. |
| **JSON** | `text(mode:"json")` | `jsonb().$type<T>()` | Same generics, same object read/write in `repo.ts`. Keeping `text(mode:"json")` risks **double-encoding** when mixed across drivers. |
| **Timestamps (epoch-ms)** | `integer().$defaultFn(Date.now)` | **`bigint(mode:"number").$defaultFn(Date.now)`** | **INT4 overflows** on `Date.now()` (~1.7e12 > 2.1e9 max). `mode:"number"` keeps a JS `number` (safe < 2^53). |
| **real / confidence** | `real(...)` | `real(...)` | Unchanged. |
| **onConflictDoUpdate** | `target: [messageId, kind]` | needs a real unique index | `extractions_msg_kind_idx` must exist in the pg schema or the upsert throws at runtime. |
| **returning()** | libsql full row | native `RETURNING *` | Better on pg; call sites unchanged. |
| **text enums** | `text(enum:[...])` | `text(enum:[...])` | Keep TEXT (no pgEnum churn). |

**The single most important rule (verification):** the "no app-code rewrite" guarantee holds **only if epoch-ms timestamp columns stay `bigint`**. `repo.ts` writes `Date.now()` to `created_at`/`updated_at`/`applied_at`/`started_at`/etc. in ~8 places. Converting those to native `timestamp`/`timestamptz` would break every write and every numeric date comparison — that **is** application-code rewriting. **Keep them `bigint(mode:"number")`.** Do **not** use `mode:"bigint"` (returns JS `BigInt`, breaks `Number(r.count)` arithmetic).

### 3.3 Dual-driver layout

Two thin per-dialect table files + a shared core; **do not** attempt a single literal schema file (`export * from <expr>` is illegal TS).

- `src/lib/db/columns.ts` — shared JSON interfaces and `$type<>()` generics.
- `src/lib/db/schema.sqlite.ts` — the **existing** schema.ts content (renamed), kept for local.
- `src/lib/db/schema.pg.ts` — Postgres tables (`pgTable`, `bigint(mode:"number")`, `boolean()`, `jsonb().$type<>()`); `$inferSelect` types stay structurally identical to the sqlite file (the JS types match).
- **Recommended (simplest):** point the deployed `schema.ts` statically at `./schema.pg`, keep `schema.sqlite.ts` for `DB_DRIVER=libsql` local runs, and select the concrete module in `client.ts`.

`client.ts` (Fluid-Compute-friendly — **module-scoped pool reused across invocations**):
```ts
// neon branch: drizzle-orm/neon-serverless + @neondatabase/serverless Pool (WebSocket, supports transactions)
const pool = new Pool({ connectionString: env.DATABASE_URL });   // module scope = reused under Fluid Compute
export const db = drizzle(pool, { schema });
// libsql branch unchanged for local.
```
Use **`neon-serverless` Pool** for the app; reserve **`neon-http`** for the one-shot migrate script only (no transactions/sessions there). `db` stays a synchronous export so `repo.ts` is untouched.

`drizzle.config.ts` (Postgres) + keep `drizzle.config.sqlite.ts` (`dialect:"turso"`):
```ts
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.pg.ts",
  out: "./drizzle/pg",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```
**Generate fresh Postgres DDL into `drizzle/pg`** — do not reuse the turso SQL. `migrate.ts` adds a pg branch (`drizzle-orm/node-postgres/migrator` against the **direct/unpooled** Neon URL — migrations want the non-pooled endpoint). `env.ts` adds `DB_DRIVER: z.enum(["libsql","neon"]).default("libsql")`.

### 3.4 Data migration (existing local `'local'` rows → Neon)
1. `drizzle-kit generate --config drizzle.config.ts` → review pg DDL.
2. Provision Neon via Marketplace; pull pooled `DATABASE_URL`.
3. `DB_DRIVER=neon npm run db:migrate`.
4. Row-copy script: **SELECT through the sqlite schema** (decoded JS objects/bools) → **INSERT through the pg schema** (re-encodes to jsonb/boolean). Timestamps copy as plain numbers into bigint. Batches of 200 with `onConflictDoNothing()` (idempotent re-runs). **Direction matters** — the wrong direction double-encodes JSON into jsonb.
5. Verify counts per table; spot-check one JSON column (`messages.headersJson`) and one boolean (`suggestions.important`).

**Files edited:** `schema.ts` (split), `client.ts`, `migrate.ts`, `drizzle.config.ts` (+ new sqlite config), `env.ts`, `package.json` (add `@neondatabase/serverless`).

---

## 4. Durable Jobs

### 4.1 Why the current pattern dies on Vercel (verified)
`src/app/api/scan/route.ts` does `void startScan(run.id, ...)` after `return NextResponse.json(...)`; `runner.ts:19` holds an in-process `Map`. Once the response flushes, the invocation is eligible to freeze — fire-and-forget after the response is not guaranteed to run, and the 300s function cap bounds any single invocation. The in-process Map is per-instance memory, meaningless across ephemeral instances.

### 4.2 The corrected WDK model (verification — this is the crux)
**REFUTED CLAIM:** *"the 300s timeout does not kill a Workflow because each step is a separate invocation."* The workflow **engine** is durable and unbounded across steps; an **individual step is itself a Vercel Function fully subject to `maxDuration`** (confirmed by vercel/workflow #1483, #943, #1106). 300s is the Pro/Enterprise **default**, raisable to 800s (GA) and ~1800s/30min (beta) — **a 15–45 min monolithic step exceeds even the beta ceiling.** Configuring `maxDuration` on the generated step routes has been **unreliable** (#1483), so do **not** plan to bump a step's limit to cover a long job.

**Correct architecture: durability comes from decomposition.** Fan the 8k emails into many short steps (one batch per step, each finishing well under the timeout); WDK provides crash-safe pause/resume and automatic retry (3× default) *across* those steps. This is exactly the existing pagination loop in `startScan`.

### 4.3 Two hard constraints from the codebase
- **The `"use workflow"` orchestrator runs in a sandbox** — no `fs`, `crypto`, `imapflow`, `nodemailer`, or `Date.now()` in control flow. The encrypted-file/KMS secret store, `connectionToProvider`, the IMAP adapter, and the AI SDK **all live in steps**. The orchestrator does loop control + `sleep` + cancellation checks only.
- **IMAP holds a live socket** (`provider.close()` at runner.ts:72,147,198,272). A provider **cannot cross a step boundary** (not serializable) or be held open across one (the function freezes). **Each step opens its own provider and closes it before returning.**

### 4.4 The `JobRunner` adapter (local-runner vs workflow-runner)

`src/lib/jobs/types.ts`:
```ts
export interface JobRunner {
  startScan(runId: string, p: { connectionId: string; limit: number }): Promise<void>;
  startApply(runId: string, p: { connectionId: string; category?: string }): Promise<void>;
  startExtract(runId: string, p: { connectionId: string; kind: ExtractionKind; limit: number }): Promise<void>;
  cancel(runId: string): Promise<boolean>;
}
```
- `local-runner.ts` — the **existing `runner.ts` verbatim**, wrapped to satisfy `JobRunner`. In-process Map cancellation stays. **Zero behavior change.**
- `workflow-runner.ts` — `startScan` calls `await start(scanWorkflow, [runId, p])`; `cancel` flips `runs.status='cancelled'`.
- `index.ts`:
```ts
export const jobs: JobRunner = process.env.JOB_RUNNER === "workflow" ? workflowRunner : localRunner;
```
The 4 API routes change **one line**: `void startScan(...)` → `await jobs.startScan(...)`. Pass the existing `repo.createRun()` id as the workflow `runId` so `/api/runs/[id]` and the panels need no changes. `JOB_RUNNER` defaults to `local`.

### 4.5 WDK step sketch (scan/classify)
```ts
const BATCH = 60; // sized to finish << function timeout

async function importPage(runId, connectionId, pageToken, remaining) {
  "use step"; // full Node.js: IMAP/Gmail, secret store, DB
  const conn = await repo.getConnection(connectionId);
  const provider = await connectionToProvider(conn);
  try {
    const r = await provider.search({ query: "is:unread", pageToken, maxResults: Math.min(200, remaining) });
    await repo.saveMessages(conn.id, r.messages);           // onConflictDoNothing => idempotent
    return { count: r.messages.length, nextToken: r.nextPageToken, ids: r.messages.map(m => m.id) };
  } finally { await provider.close(); }                      // socket MUST NOT cross a step
}

async function classifyBatch(runId, connectionId, ids) {
  "use step";
  const msgs = await repo.getMessagesByIds(ids);            // tiny new repo helper
  // rules first (evaluateRules), then AI SDK classifyInbox on the remainder
  await repo.saveSuggestions(rows);                         // unique (tenant,messageId,runId) => idempotent on replay
  await repo.markClassified(classifiedIds);
  return classifiedIds.length;
}

async function isCancelled(runId) { "use step"; return (await repo.getRun(runId))?.status === "cancelled"; }

export async function scanWorkflow(runId, p) {
  "use workflow";                                           // sandbox: orchestration only
  // Phase 1: page metadata, persist cursor each page
  // Phase 2: for each BATCH slice -> if isCancelled, finalize('cancelled'); else classifyBatch + writeProgress
  // finalize('completed', processed)
}
```
**Re-establish tenant context inside the workflow** from the run row (§2.5) before any scoped repo call. `startApply` (batches 100–200, no LLM) and `startExtract` (batches 25–40, one full-body fetch + LLM each) map identically: setup step → loop of batch steps → finalize step.

### 4.6 Idempotency (replay-safe — steps re-run)
- `saveMessages` (`onConflictDoNothing`, repo.ts:123) — re-import is a no-op.
- `saveSuggestions` (`onConflictDoNothing` + unique `(tenant,messageId,runId)`) — no dupes on replay.
- `saveExtraction` (`onConflictDoUpdate` on `(tenant,messageId,kind)`) — overwrites, no dupes.
- **Apply is the one non-idempotent risk:** gate each item on `suggestions.status='approved'` and flip to `applied` **in the same step**, so a replay sees `applied` and skips.

### 4.7 Cancellation
Replace the in-process Map with a **DB `status='cancelled'` flag** checked between batches (granularity = one batch, acceptable). Optional `npx workflow cancel <runId>` for hard teardown; partial progress is preserved.

### 4.8 Cron-chunking fallback (when to use)
A `/api/cron/jobs/tick` route (`runtime='nodejs'`, `maxDuration=300`) processes **N items per invocation** via `runs.cursor`, self-rescheduled by Vercel Cron (`* * * * *`), reusing the same step bodies. Claim the run with a heartbeat guard to prevent two ticks racing. **Use only** for a no-dependency first deploy with ≤60s chunk latency and modest retry needs — a single global tick **serializes all tenants** and is bounded by Cron granularity/per-plan limits. **Prefer WDK** for multi-tenant concurrency, per-step retry/backoff, hooks, and replay; graduate by flipping `JOB_RUNNER`.

### 4.9 Migration checklist
1. `pnpm add workflow @workflow/ai`; add `withWorkflow` in `next.config.ts`; confirm compat with Next 16.2.x.
2. Add `jobs/{types,index,local-runner,workflow-runner}.ts` + `jobs/workflows/{scan,apply,extract}.workflow.ts`; move `runner.ts` into `local-runner.ts` unchanged.
3. Add `repo.getMessagesByIds(ids)` (only new query needed).
4. Change the 4 API routes to `await jobs.startX(...)`.
5. Wire the cancel route to `jobs.cancel(runId)`.
6. Keep `JOB_RUNNER` unset locally; set `=workflow` on Vercel.

---

## 5. Secrets / KMS + Tenant Isolation Threat Model

### 5.1 Contract that stays identical
`src/lib/secrets/store.ts` `SecretStore { get/set/delete }` is unchanged — the 3 callers (`oauth/google/callback/route.ts`, `email/adapter.ts`, `classify/provider-config.ts`) keep working. **Resolve tenant via AsyncLocalStorage (§2.2), not by widening the signature**, so the interface stays byte-identical. The only change is the factory:
```ts
export function getSecretStore(): SecretStore {
  return env.SECRETS_BACKEND === "kms" ? kmsSecretStore : encryptedFileStore;
}
```

### 5.2 The `secrets` table (envelope encryption)
Credential ciphertext goes in a **new `secrets` table**, NOT in `connections` — `connections.secretRef` stays a pure pointer.

```ts
export const secrets = pgTable("secrets", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  tenantId: text("tenant_id").notNull().default("local"),
  ref: text("ref").notNull(),                 // "connection:<id>" | "model:default"
  ciphertext: text("ciphertext").notNull(),   // base64 AES-256-GCM(plaintext, DEK)
  iv: text("iv").notNull(),                    // 12-byte GCM nonce
  authTag: text("auth_tag").notNull(),
  wrappedDek: text("wrapped_dek").notNull(),   // KMS CiphertextBlob
  kmsKeyId: text("kms_key_id").notNull(),
  keyVersion: integer("key_version").notNull().default(1),
  createdAt: bigint("created_at", { mode: "number" }).notNull().$defaultFn(() => Date.now()),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull().$defaultFn(() => Date.now()),
}, (t) => [uniqueIndex("secrets_tenant_ref_idx").on(t.tenantId, t.ref), index("secrets_tenant_idx").on(t.tenantId)]);
```

### 5.3 KMS envelope scheme
- Per-secret random **256-bit DEK** seals plaintext with AES-256-GCM locally; the DEK is wrapped by a per-tenant KMS CMK via **`GenerateDataKey`**. KMS only ever sees a 32-byte key — never the IMAP password/refresh token (and direct KMS `Encrypt` is barred anyway by its 4 KB limit).
- **`EncryptionContext = { tenantId, ref }`** is authenticated AAD: required byte-identical to decrypt and logged in CloudTrail. **This is the cryptographic anchor of isolation** — a cross-tenant row physically fails to `Decrypt`.
- DEK zeroed (`dek.fill(0)`) after use; cache decrypted secrets in-memory **per request/run only**, never persisted.
- **Vercel → KMS with ZERO static AWS keys** via OIDC: `awsCredentialsProvider({ roleArn })` → `AssumeRoleWithWebIdentity`. Only `AWS_ROLE_ARN`/`AWS_REGION`/`KMS_KEY_ID` (non-secret identifiers) go in Vercel env.

### 5.4 Three isolation layers (all required)
1. **Identity (Clerk):** tenant = `orgId ?? userId`, server-side only — never from request body/query/header. Stored in AsyncLocalStorage in middleware/proxy.
2. **Repo-layer scoping (§2.4):** every query filters `eq(table.tenantId, getTenantId())`.
3. **Neon Postgres RLS (defense in depth):** `ENABLE ROW LEVEL SECURITY` + `CREATE POLICY tenant_isolation ... USING (tenant_id = current_setting('app.tenant_id', true))`; set the GUC per request/txn with `set_config('app.tenant_id', $1, true)`. Apply to messages, suggestions, extractions, runs, classification_cache, connections, categories, rules, settings, secrets. Use Drizzle `pgPolicy` to declare alongside the schema. **Use Neon's pooled endpoint** from functions (direct connections exhaust under Fluid concurrency).

**Background jobs run outside the Clerk request** → they cannot derive tenant from `auth()`. The worker sets both AsyncLocalStorage and `app.tenant_id` from the **run row's `tenant_id`** (carried in the signed/internal step payload) before any DB/secret access. A miss here is a cross-tenant leak.

### 5.5 Key rotation
- **CMK material:** `EnableKeyRotation` (AWS keeps old versions, auto-selects on Decrypt → **no re-wrap of `wrappedDek` needed**). Zero-effort.
- **DEK re-wrap:** on-demand job (`get → set`, bump `keyVersion`) for incident response / per-tenant CMK migration (`kmsKeyId` per row enables migrating one tenant to a dedicated CMK).
- **`APP_ENCRYPTION_KEY`:** local file store only; decrypt-all/re-encrypt-all.

### 5.6 Local file → KMS migration
Decrypt each ref with `APP_ENCRYPTION_KEY`, re-seal through `kmsSecretStore.set` under tenant `'local'`, verify `get(ref) === plaintext` for every ref, **then** archive `secrets.enc.migrated` and flip `SECRETS_BACKEND=kms`. **Do NOT delete `secrets.enc` until KMS reads are verified in prod** — `APP_KMS_KEY`/data loss is unrecoverable (plaintext exists nowhere else).

### 5.7 Threat model

| Threat | Vector | Mitigation |
|---|---|---|
| DB dump / Neon snapshot leak | stolen backup, SQLi reading `secrets` | rows hold only ciphertext + wrapped DEK; useless without assumed IAM role + matching encryption context. |
| **Cross-tenant read (core SaaS risk)** | A queries B's mail/suggestions/secrets | 3 layers: repo filter + RLS + KMS encryption-context binding (B's `wrappedDek` won't decrypt under A's context → throws). |
| Spoofed tenant id | client sends `tenantId` | tenant derived **only** from Clerk server-side. |
| Stolen Vercel env | leaked deploy env | no AWS static keys; OIDC trust scoped to your Vercel team/project `aud`/`sub`. |
| Compromised runtime (RCE) | function exploit | can Decrypt only the current request's context; bulk reads need each row's exact context, are auditable in CloudTrail, rate-limitable; dedicated CMKs cap blast radius. |
| Background worker leakage | step touches wrong tenant | worker sets `app.tenant_id` + ALS from signed step payload; RLS still enforces. |
| Local file theft | stolen `secrets.enc` | AES-256-GCM, scrypt-derived key from `APP_ENCRYPTION_KEY` (not in file), mode 0o600 — unchanged from today. |

**What NEVER enters the DB:** plaintext IMAP passwords / OAuth refresh tokens / model API keys; plaintext DEKs (only the *wrapped* DEK); CMK material; `APP_ENCRYPTION_KEY`/`APP_KMS_KEY`; static AWS creds (none exist under OIDC); decrypted secrets in logs.

---

## 6. Deployment RUNBOOK

> Execute top-to-bottom. **Phase 0 starts FIRST and in parallel** — it is the longest pole (weeks).

### Phase 0 — Google OAuth / CASA (the multi-week blocker)
1. Google Cloud Console → OAuth consent screen: External, In production; app name, logo, support email, authorized domain = prod apex.
2. Add Authorized redirect URIs to the Web client: `https://app.yourdomain.com/api/oauth/google/callback` (prod) + one per **stable** preview alias (e.g. `https://staging.yourdomain.com/...`). **Vercel preview URLs are dynamic** — route OAuth testing through ONE stable alias, not per-PR URLs.
3. **`gmail.modify` is a RESTRICTED scope** (verified present in `google-oauth.ts`, alongside `gmail.labels`, `gmail.compose`, `gmail.settings.basic`). Production multi-tenant therefore requires: (a) Brand verification (2–3 business days); (b) per-scope restricted justification; (c) a YouTube demo of the OAuth flow + scope usage; (d) privacy policy + ToS + in-product disclosure; (e) **CASA Tier 2** annual third-party assessment (~weeks lead time, ~$500/yr). Until verified you are **capped at 100 test users** with the unverified-app warning — fine for private beta, **blocking for public launch**.
4. **Mitigation:** keep the **IMAP/App-Password path** (`imap-adapter.ts`) as the no-verification onboarding fallback so paying users can connect before CASA clears.

### Phase 1 — Provision infra
5. Create the Vercel project (Next.js auto-detected; Fluid Compute default). `vercel link`.
6. **Neon Postgres** via Marketplace (Vercel Postgres is discontinued) → auto-injects pooled `DATABASE_URL` + unpooled var. Use **pooled** for serverless, **unpooled** for migrations.
7. **Clerk** via Marketplace → auto-injects `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY`. Enable the **Organizations feature** (not on by default).
8. Enable **AI Gateway** (`AI_GATEWAY_API_KEY`) for metered managed model calls; keep BYOK envs for free tier.
9. Provision **AWS KMS** + IAM role; scope the OIDC trust policy to your Vercel team/project; restrict the role to `kms:GenerateDataKey` + `kms:Decrypt` on your CMK(s), requiring the `tenantId` encryption-context key.

### Phase 2 — Code for cloud parity
10. Add the Neon Drizzle path + `schema.pg.ts`; generate fresh Postgres migrations into `drizzle/pg` (§3).
11. Add `kmsSecretStore`; switch `getSecretStore()` by `SECRETS_BACKEND` (§5).
12. Convert `startScan/startApply/startExtract` to WDK (§4); route becomes create-run → `start(...)` → return `runId`.
13. Retrofit `repo.ts` for tenant scoping (§2.4) + add `proxy.ts` Clerk middleware.

### Phase 3 — Environment variables
14. Set per environment (Production / Preview / Development). Mark `*_SECRET_KEY`, `CLERK_SECRET_KEY`, `GOOGLE_OAUTH_CLIENT_SECRET`, `APP_KMS_KEY` as **Sensitive**:
```
# App / DB
NEXT_PUBLIC_APP_URL, APP_ENCRYPTION_KEY, APP_KMS_KEY, DATABASE_URL (Neon pooled), DATABASE_URL_UNPOOLED
DB_DRIVER=neon  SECRETS_BACKEND=kms  AUTH_MODE=clerk  JOB_RUNNER=workflow
# Auth (Clerk Marketplace)        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, CLERK_WEBHOOK_SECRET
# Google OAuth                     GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI (from NEXT_PUBLIC_APP_URL)
# KMS (non-secret identifiers)     AWS_ROLE_ARN, AWS_REGION, KMS_KEY_ID
# Models                           AI_GATEWAY_API_KEY, [ANTHROPIC_API_KEY/OPENAI_API_KEY/... BYOK optional]
# Billing                          STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
                                   STRIPE_PRICE_PRO_SEAT, STRIPE_PRICE_METER_CLASSIFIED, STRIPE_PRICE_METER_MODELCALLS
```

### Phase 4 — Vercel config (functions, crons)
15. `vercel.json`/typed config:
```ts
functions: {
  "app/api/scan/route.ts":    { maxDuration: 60 },   // just enqueues
  "app/api/extract/route.ts": { maxDuration: 60 },
  "app/.well-known/workflow/v1/step/route.ts": { maxDuration: 300 }, // headroom; KEEP batches short (§4.2)
},
crons: [
  { path: "/api/cron/reap-runs",   schedule: "*/10 * * * *" },  // resume/fail stale heartbeats
  { path: "/api/cron/usage-rollup", schedule: "0 3 * * *" },    // reset free-tier counters
],
```
Cron routes are Node functions; guard with `Authorization: Bearer ${CRON_SECRET}`. **Do not rely on bumping step `maxDuration` to cover long jobs (verification #1483) — design short steps instead.**

### Phase 5 — Build / deploy
16. **Migrations:** run `drizzle-kit migrate` against Neon using `DATABASE_URL_UNPOOLED` (direct connection) as a Deploy Hook or build guard, before promote.
17. **Preview:** each PR gets a preview deployment — use a **separate Stripe test mode**, a **Neon DB branch** (auto-created per preview), and Clerk's **development instance** so previews never touch prod data or live charges.
18. **Production:** `vercel --prod` (or push to the production branch) only after migrations succeed. Attach the apex/`app.` domain; confirm `GOOGLE_OAUTH_REDIRECT_URI` matches Google exactly.
19. **Smoke test:** Clerk sign-in → connect Gmail (OAuth) → start scan → confirm a Workflow run in Observability → poll the `runs` row to completion → approve a suggestion → apply.

---

## 7. Billing Model (Stripe)

| Tier | Price | Includes | Gating |
|---|---|---|---|
| **Free** | $0 | 1 connection, 1 seat, 1,000 classified emails/mo, **BYOK models only**, suggest-only | hard cap in the Workflow step |
| **Pro** | flat per-seat/mo (`STRIPE_PRICE_PRO_SEAT`, qty = seats) | N connections, ~25,000 classified emails/mo included, AI Gateway managed models, apply/extract | overage meters past allotment |
| **Overage (on Pro)** | per-unit | classified emails (`..._METER_CLASSIFIED`) + managed model calls (`..._METER_MODELCALLS`) | meter events |

**Meter (3):** `classified_emails` (increment by `classifiedIds.length` at end of each scan step), `model_calls` (per AI-Gateway LLM call; skip for BYOK/free), `active_connections` (an *entitlement count* at connect time, not metered usage).

**Wiring:** Checkout (`mode:subscription`, `client_reference_id = tenantId`) → Customer Portal → report usage via the **Stripe v2 meter-event stream** → webhooks (`/api/webhooks/stripe`, raw body, verify `STRIPE_WEBHOOK_SECRET`, idempotent on `event.id`) writing an `entitlements` table on `checkout.session.completed`, `customer.subscription.*`, `invoice.payment_failed`/`paid`.

**⚠ Replay-safe metering (verification):** Workflow steps **replay on retry**, so meter events **must** carry a deterministic `identifier = ${runId}:${stepIndex}` for idempotency — otherwise you **double-bill** usage.

**Enforcement (authoritative, server-side):**
- `entitlements` table (`tenantId, tier, status, seats, includedClassified, connectionsAllowed, periodEnd`).
- **`proxy.ts`/middleware:** block app routes when status ∈ {canceled, past_due beyond grace} → redirect to billing.
- **In the scan step (not the UI):** read month-to-date `classified_emails`; free-tier ≥1,000 → stop the run with `quota_exceeded` in the `runs` row; Pro → allow with the metered price attached so overage bills.
- **Connection gate:** at OAuth/IMAP connect, count active connections vs `connectionsAllowed`; reject with upsell.

---

## 8. Ordered Build Plan

### Track A — Buildable + verifiable LOCALLY now (no accounts, no deploy)
Everything here ships behind unset flags, keeping the single-user app byte-for-byte unchanged. Verify with the existing `'local'` data **before** wiring any external service.

1. **Tenancy data model + correctness fixes** — add `tenants`/`users`, seed `local`, add the FK to `tenant()`, and the **three PK fixes** (messages composite, settings on `tenant_id`, cache composite) + tenant-prefixed composite uniques. Drizzle migration; trivial backfill (all rows are `'local'`). *Verify: app behaves identically.*
2. **`auth/context.ts` (AsyncLocalStorage) + `getTenantId()`/`withTenant()`/`runWithTenant()`** — with `AUTH_MODE` unset, returns `'local'`/passthrough. *Verify locally.*
3. **`repo.ts` retrofit** — mechanical `T()` + WHERE-scope + INSERT-stamp pass over all ~40 functions. *Verify: two-tenant isolation test + grep gate, run against local data.*
4. **Job-context shim** — `getRunUnscoped` + `runWithTenant`-from-run-row in `startScan/startApply/startExtract` (§2.5). *Verify: jobs still complete locally.*
5. **`JobRunner` adapter + interface** — `types.ts`, `index.ts`, move `runner.ts` → `local-runner.ts` verbatim, change the 4 routes to `await jobs.startX(...)`. *Verify: `JOB_RUNNER` unset → identical local behavior.*
6. **Dual-dialect schema split** — `columns.ts` + `schema.sqlite.ts` (renamed) + `schema.pg.ts` (`bigint(mode:"number")`/`boolean()`/`jsonb`); `client.ts` dual-driver branch; `migrate.ts` pg branch; `drizzle.config` split; `env.ts` `DB_DRIVER`. Generate `drizzle/pg` DDL. *Verify: `DB_DRIVER=libsql` build runs unchanged; pg DDL reviewed.*
7. **`SecretStore` factory seam + `secrets` table schema + `kmsSecretStore` skeleton** — interface unchanged; KMS calls stubbed/guarded by `SECRETS_BACKEND`. *Verify: file store still selected by default.*
8. **WDK workflow modules (`scan/apply/extract.workflow.ts`) + `workflow-runner.ts` + `getMessagesByIds`** — written and type-checked; tenant re-established from run row; idempotent step bodies; apply gated on `status='approved'`. *Verify: type-check + local dry-run of step bodies as plain functions.*
9. **Billing seam (no Stripe account):** `entitlements` table, gate-check helpers, meter-increment call sites with `identifier=${runId}:${stepIndex}`, webhook route scaffold. *Verify: type-check + unit-test the cap logic.*

### Track B — Needs accounts / deploy (external dependencies)
**Start B0 in parallel with all of Track A** — it is the critical path.

- **B0. Google OAuth / CASA Tier 2 verification** (Phase 0) — weeks of lead time, ~$500/yr. Keep IMAP/App-Password as the fallback so launch isn't blocked.
- **B1. Neon** — provision via Marketplace; run pg migrations (unpooled URL); run the libsql→Neon row-copy; verify counts + JSON/boolean round-trip.
- **B2. Clerk** — Marketplace install, enable Organizations feature, `proxy.ts` (Next.js 16), sign-in/up pages, `OrganizationSwitcher`, provisioning webhook; flip `AUTH_MODE=clerk` on Vercel only.
- **B3. AWS KMS + OIDC** — CMK, scoped IAM trust + key policy; migrate the local vault; verify KMS reads in prod **before** deleting `secrets.enc`; flip `SECRETS_BACKEND=kms`.
- **B4. Vercel deploy + WDK runtime** — `JOB_RUNNER=workflow`, crons, function config; confirm short-step durability in Observability with a real 8k scan.
- **B5. Stripe** — meters, prices, Checkout/Portal, webhooks → `entitlements`; verify replay-safe metering with a deliberately-retried step.

**Dependency edges:** B2/B3 require B1 (RLS + KMS rows need Postgres). B5 requires B2 (tenant identity). B4 can run on Neon before B5 (billing) lands. B0 gates **public** launch but not private beta (IMAP fallback).

---

## 9. Claims That Did Not Hold (verification corrections, consolidated)

1. **❌ "The 300s timeout does not kill a Workflow because each step is a separate invocation."** — *Materially false as the justification.* Each step **is** a Vercel Function bounded by `maxDuration` (confirmed vercel/workflow #1483, #943, #1106). 300s is the default (→800s GA, ~1800s/30min beta); a 15–45 min monolithic step exceeds even the beta ceiling. **Durability comes from decomposing into many short steps**, not from any step being exempt. Bumping step `maxDuration` is also unreliable (#1483) — design short batches. *(The conclusion "use WDK" is correct; the reasoning was wrong, and following it literally would produce one giant step that fails.)*

2. **⚠ "DB swap with small column-type adjustments, no app-code rewrite."** — *Holds with two precise caveats.* (a) It is a **schema rewrite** — `sqliteTable`/`pgTable` are type-incompatible; every table/column in `schema.pg.ts` is re-authored. (b) The no-rewrite guarantee holds **only if epoch-ms columns stay `bigint(mode:"number")`**; converting to native `timestamp`/`timestamptz` breaks ~8 `Date.now()` write sites and all numeric date math. `repo.ts` query *logic* genuinely survives (verified: dialect-agnostic builders, no `db.transaction()`).

3. **⚠ "Clerk via Vercel Marketplace, clerkMiddleware in middleware.ts."** — *Substance holds; one hard error.* On **Next.js 16 the file is `proxy.ts`** (middleware → proxy rename), with Clerk Core 3. Also: the Marketplace-provisioned "Organization" is the billing entity, **not** the in-app Organizations feature (which must be enabled separately and is quota-capped); the single-user bypass is app-built and must be an explicit null-org branch with data-layer enforcement.

4. **✓ Held:** the envelope-encryption/KMS/OIDC secret design, the AsyncLocalStorage tenant-context pattern, the `JobRunner` adapter, and the Stripe v2 meter-event model — all verified sound, with the replay-safe `identifier=${runId}:${stepIndex}` requirement called out as load-bearing.

**Live-codebase confirmations:** `messages.id` is the raw provider id (schema.ts:73), `settings.id` defaults `"singleton"` (schema.ts:268), `classificationCache` PK is `featureHash` (schema.ts:251), runner uses in-process `Map` + fire-and-forget (runner.ts:19,39) with `provider.close()` per phase, client is libsql/turso, and the four Gmail scopes including RESTRICTED `gmail.modify` are present (google-oauth.ts:6–9).