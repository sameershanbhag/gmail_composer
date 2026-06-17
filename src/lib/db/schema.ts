import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";
import { getTenantId } from "../auth/context";

// ---------------------------------------------------------------------------
// Shared column helpers. `tenant_id` defaults to the CURRENT tenant: 'local' in
// single-user mode, the signed-in user's tenant in AUTH_MODE=auth — so every
// INSERT is auto-scoped and only reads need explicit filtering.
// ---------------------------------------------------------------------------
const pk = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => nanoid());
const tenant = () =>
  text("tenant_id")
    .notNull()
    .$defaultFn(() => getTenantId());
const createdAt = () =>
  integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now());
const updatedAt = () =>
  integer("updated_at")
    .notNull()
    .$defaultFn(() => Date.now());

// JSON column shapes
export interface ConnectionProviderConfig {
  host?: string;
  port?: number;
  tls?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  scopes?: string[];
  historyId?: string;
  uidValidity?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// connections — a linked mailbox (Gmail API OAuth or IMAP/SMTP App Password)
// ---------------------------------------------------------------------------
export const connections = sqliteTable("connections", {
  id: pk(),
  tenantId: tenant(),
  provider: text("provider", { enum: ["gmail", "imap"] }).notNull(),
  method: text("method", {
    enum: ["oauth", "app_password", "imap_basic"],
  }).notNull(),
  emailAddress: text("email_address").notNull(),
  /** key into the SecretStore — secrets are NEVER stored in the DB */
  secretRef: text("secret_ref").notNull(),
  providerConfig: text("provider_config", {
    mode: "json",
  }).$type<ConnectionProviderConfig>(),
  status: text("status", {
    enum: ["active", "error", "disconnected"],
  })
    .notNull()
    .default("active"),
  lastSyncedAt: integer("last_synced_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// messages — cached metadata (NO bodies stored for triage; headers + snippet)
// ---------------------------------------------------------------------------
export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(), // provider message id
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    tenantId: tenant(),
    threadId: text("thread_id"),
    fromAddress: text("from_address"),
    fromName: text("from_name"),
    toAddresses: text("to_addresses", { mode: "json" }).$type<string[]>(),
    subject: text("subject"),
    snippet: text("snippet"),
    headersJson: text("headers_json", {
      mode: "json",
    }).$type<Record<string, string>>(),
    gmailLabels: text("gmail_labels", { mode: "json" }).$type<string[]>(),
    unread: integer("unread", { mode: "boolean" }).default(true),
    hasAttachments: integer("has_attachments", { mode: "boolean" }).default(
      false,
    ),
    internalDate: integer("internal_date"),
    receivedAt: integer("received_at"),
    sizeEstimate: integer("size_estimate"),
    featureHash: text("feature_hash"),
    classifiedAt: integer("classified_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conn_thread_idx").on(t.connectionId, t.threadId),
    index("messages_received_idx").on(t.tenantId, t.receivedAt),
    index("messages_classified_idx").on(t.classifiedAt),
    index("messages_feature_idx").on(t.featureHash),
  ],
);

// ---------------------------------------------------------------------------
// categories — the taxonomy (seeded with the 10 defaults, user-extendable)
// ---------------------------------------------------------------------------
export const categories = sqliteTable(
  "categories",
  {
    id: pk(),
    tenantId: tenant(),
    name: text("name").notNull(),
    description: text("description"), // feeds the classifier prompt
    color: text("color"),
    gmailLabelId: text("gmail_label_id"),
    disposition: text("disposition"), // e.g. 'auto', 'review', 'review_trash'
    isSystem: integer("is_system", { mode: "boolean" }).default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("categories_tenant_name_idx").on(t.tenantId, t.name)],
);

// ---------------------------------------------------------------------------
// rules — deterministic rules AND AI use-case plugins (one composable model)
// ---------------------------------------------------------------------------
export const rules = sqliteTable("rules", {
  id: pk(),
  tenantId: tenant(),
  name: text("name").notNull(),
  description: text("description"),
  type: text("type", { enum: ["deterministic", "ai_use_case"] })
    .notNull()
    .default("deterministic"),
  theme: text("theme"), // cleanup | triage | extraction | compose | notifications | productivity
  origin: text("origin", {
    enum: ["builtin", "user", "proposed", "forked"],
  })
    .notNull()
    .default("user"),
  forkedFrom: text("forked_from"),
  status: text("status", {
    enum: ["active", "draft", "proposed", "archived"],
  })
    .notNull()
    .default("active"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  priority: integer("priority").notNull().default(100),
  stopOnMatch: integer("stop_on_match", { mode: "boolean" }).default(false),
  requiresApproval: integer("requires_approval", { mode: "boolean" })
    .notNull()
    .default(true),
  confidenceThreshold: real("confidence_threshold").default(0.8),
  /** Scope/matcher/actions for the plugin runtime; conditions for simple rules */
  scopeJson: text("scope_json", { mode: "json" }).$type<unknown>(),
  matcherJson: text("matcher_json", { mode: "json" }).$type<unknown>(),
  actionsJson: text("actions_json", { mode: "json" }).$type<unknown[]>(),
  conditionsJson: text("conditions_json", { mode: "json" }).$type<unknown>(),
  promptHint: text("prompt_hint"),
  instruction: text("instruction"),
  categoryId: text("category_id").references(() => categories.id, {
    onDelete: "set null",
  }),
  metricsJson: text("metrics_json", {
    mode: "json",
  }).$type<Record<string, number>>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// runs — long-running jobs (import / classify / apply / analyze); resumable
// ---------------------------------------------------------------------------
export const runs = sqliteTable("runs", {
  id: pk(),
  tenantId: tenant(),
  connectionId: text("connection_id").references(() => connections.id, {
    onDelete: "cascade",
  }),
  type: text("type", {
    enum: ["import", "classify", "apply", "analyze", "extract"],
  }).notNull(),
  status: text("status", {
    enum: ["queued", "running", "paused", "completed", "failed", "cancelled"],
  })
    .notNull()
    .default("queued"),
  total: integer("total").notNull().default(0),
  processed: integer("processed").notNull().default(0),
  succeeded: integer("succeeded").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  cursor: text("cursor"), // pageToken / lastId for crash-resume
  progress: real("progress").notNull().default(0),
  errorText: text("error_text"),
  promptVersion: text("prompt_version"),
  modelId: text("model_id"),
  startedAt: integer("started_at"),
  finishedAt: integer("finished_at"),
  heartbeatAt: integer("heartbeat_at"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// suggestions — proposed actions awaiting human approval (suggest-only gate)
// ---------------------------------------------------------------------------
export const suggestions = sqliteTable(
  "suggestions",
  {
    id: pk(),
    tenantId: tenant(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    suggestedAction: text("suggested_action").notNull(), // e.g. 'label', 'archive', 'trash'
    source: text("source", { enum: ["rule", "ai", "heuristic"] }).notNull(),
    ruleId: text("rule_id").references(() => rules.id, {
      onDelete: "set null",
    }),
    confidence: real("confidence"),
    reasoning: text("reasoning"),
    important: integer("important", { mode: "boolean" }).default(false),
    groupKey: text("group_key"),
    status: text("status", {
      enum: ["pending", "approved", "rejected", "applied", "failed"],
    })
      .notNull()
      .default("pending"),
    appliedAt: integer("applied_at"),
    errorText: text("error_text"),
    createdAt: createdAt(),
  },
  (t) => [
    index("suggestions_status_cat_idx").on(t.status, t.categoryId),
    index("suggestions_message_idx").on(t.messageId),
    index("suggestions_group_idx").on(t.groupKey),
    uniqueIndex("suggestions_message_run_idx").on(t.messageId, t.runId),
  ],
);

// ---------------------------------------------------------------------------
// classification_cache — feature-hash keyed; human decisions are sticky
// ---------------------------------------------------------------------------
export const classificationCache = sqliteTable("classification_cache", {
  featureHash: text("feature_hash").primaryKey(),
  tenantId: tenant(),
  groupKey: text("group_key"),
  label: text("label"),
  confidence: real("confidence"),
  important: integer("important", { mode: "boolean" }).default(false),
  source: text("source", { enum: ["heuristic", "llm", "human"] }),
  modelId: text("model_id"),
  promptVersion: text("prompt_version"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// settings — singleton locally; per-tenant in SaaS
// ---------------------------------------------------------------------------
export const settings = sqliteTable("settings", {
  id: text("id").primaryKey().default("singleton"),
  tenantId: tenant(),
  classificationConnectionId: text("classification_connection_id"),
  embeddingConnectionId: text("embedding_connection_id"),
  defaultModel: text("default_model"),
  modelConfigJson: text("model_config_json", {
    mode: "json",
  }).$type<Record<string, unknown>>(),
  /** 1.0 = nothing auto-applies (always require approval) — safe default */
  autoApplyThreshold: real("auto_apply_threshold").notNull().default(1.0),
  scanWindowDays: integer("scan_window_days").notNull().default(0), // 0 = all
  json: text("json", { mode: "json" }).$type<Record<string, unknown>>(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// tenants / users (M8) — the row-scope root. 'local' is the seeded default.
// Composite-PK correctness fixes + the tenant() FK land with the SaaS
// migration (see .design/M8-PLAN.md §2); these tables are additive + safe.
// ---------------------------------------------------------------------------
export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(), // 'local' for single-user; nanoid in SaaS
    name: text("name").notNull(),
    clerkOrgId: text("clerk_org_id"),
    clerkUserId: text("clerk_user_id"),
    plan: text("plan", { enum: ["local", "free", "pro"] })
      .notNull()
      .default("free"),
    status: text("status", { enum: ["active", "suspended"] })
      .notNull()
      .default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("tenants_clerk_org_idx").on(t.clerkOrgId),
    uniqueIndex("tenants_clerk_user_idx").on(t.clerkUserId),
  ],
);

export const users = sqliteTable(
  "users",
  {
    id: pk(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash"), // built-in email/password auth
    name: text("name"),
    clerkUserId: text("clerk_user_id"), // reserved for the Clerk option
    role: text("role", { enum: ["owner", "admin", "member"] })
      .notNull()
      .default("member"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_idx").on(t.email),
    index("users_clerk_idx").on(t.clerkUserId),
  ],
);

// sessions — opaque-token cookie sessions for the built-in auth.
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(), // random 32-byte token
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// extractions — structured fields pulled from messages (OTP, receipt, …)
// ---------------------------------------------------------------------------
export const extractions = sqliteTable(
  "extractions",
  {
    id: pk(),
    tenantId: tenant(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // otp | receipt | shipping | bill
    fieldsJson: text("fields_json", {
      mode: "json",
    }).$type<Record<string, string>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("extractions_kind_idx").on(t.kind),
    uniqueIndex("extractions_msg_kind_idx").on(t.messageId, t.kind),
  ],
);

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------
export type Connection = typeof connections.$inferSelect;
export type NewConnection = typeof connections.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type Rule = typeof rules.$inferSelect;
export type NewRule = typeof rules.$inferInsert;
export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;
export type Suggestion = typeof suggestions.$inferSelect;
export type NewSuggestion = typeof suggestions.$inferInsert;
export type ClassificationCacheRow = typeof classificationCache.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Extraction = typeof extractions.$inferSelect;
export type NewExtraction = typeof extractions.$inferInsert;
export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
