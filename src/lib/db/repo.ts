import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./client";
import {
  categories,
  connections,
  extractions,
  messages,
  rules,
  runs,
  settings,
  suggestions,
  tenants,
  type Connection,
  type NewConnection,
  type NewRule,
  type NewRun,
  type NewSuggestion,
  type Rule,
  type Run,
  type Settings,
  type Suggestion,
} from "./schema";
import type { EmailMessage } from "@/lib/email/types";
import { TAXONOMY, categoryLabel } from "@/lib/classify/taxonomy";
import { BUILTIN_RULES } from "@/lib/rules/builtins";
import type { CompiledRule } from "@/lib/rules/engine";
import type { RuleDefinition, RuleOutcome } from "@/lib/rules/types";
import { getTenantId } from "@/lib/auth/context";

type SugStatus = Suggestion["status"];

/** Current tenant id (local mode → 'local'). Every read filters by this. */
const T = getTenantId;

// --- tenants (M8) ----------------------------------------------------------
export async function seedLocalTenant(): Promise<void> {
  await db
    .insert(tenants)
    .values({ id: "local", name: "Local", plan: "local" })
    .onConflictDoNothing();
}

// --- categories ------------------------------------------------------------
export async function seedCategories(): Promise<void> {
  await seedLocalTenant();
  const rows = TAXONOMY.map((c) => ({
    name: c.name,
    description: c.description,
    disposition: c.disposition,
    gmailLabelId: categoryLabel(c.name),
    isSystem: true,
  }));
  await db.insert(categories).values(rows).onConflictDoNothing();
}

export async function getCategoryMap(): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.tenantId, T()));
  return new Map(rows.map((r) => [r.name, r.id]));
}

// --- connections -----------------------------------------------------------
export async function getConnection(id: string): Promise<Connection | undefined> {
  const [c] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.id, id), eq(connections.tenantId, T())))
    .limit(1);
  return c;
}

export async function findConnectionByEmail(
  email: string,
): Promise<Connection | undefined> {
  const [c] = await db
    .select()
    .from(connections)
    .where(
      and(eq(connections.emailAddress, email), eq(connections.tenantId, T())),
    )
    .limit(1);
  return c;
}

export async function insertConnection(
  values: NewConnection,
): Promise<Connection> {
  const [c] = await db.insert(connections).values(values).returning();
  return c;
}

export async function updateConnection(
  id: string,
  patch: Partial<NewConnection>,
): Promise<void> {
  await db
    .update(connections)
    .set({ ...patch, updatedAt: Date.now() })
    .where(and(eq(connections.id, id), eq(connections.tenantId, T())));
}

export async function listConnections(): Promise<Connection[]> {
  return db
    .select()
    .from(connections)
    .where(eq(connections.tenantId, T()))
    .orderBy(desc(connections.createdAt));
}

// --- messages --------------------------------------------------------------
function toMessageRow(connectionId: string, m: EmailMessage) {
  const ts = m.date ? Date.parse(m.date) : NaN;
  const when = Number.isNaN(ts) ? undefined : ts;
  return {
    id: m.id,
    connectionId,
    threadId: m.threadId,
    fromAddress: m.from,
    fromName: m.fromName,
    toAddresses: m.to,
    subject: m.subject,
    snippet: m.snippet,
    headersJson: m.headers,
    gmailLabels: m.labelIds,
    unread: m.unread,
    hasAttachments: m.hasAttachments,
    internalDate: when,
    receivedAt: when,
    sizeEstimate: m.sizeEstimate,
  };
}

export async function saveMessages(
  connectionId: string,
  msgs: EmailMessage[],
): Promise<void> {
  if (!msgs.length) return;
  const rows = msgs.map((m) => toMessageRow(connectionId, m));
  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(messages)
      .values(rows.slice(i, i + 200))
      .onConflictDoNothing();
  }
}

export async function markClassified(ids: string[]): Promise<void> {
  const now = Date.now();
  for (let i = 0; i < ids.length; i += 400) {
    await db
      .update(messages)
      .set({ classifiedAt: now })
      .where(
        and(
          inArray(messages.id, ids.slice(i, i + 400)),
          eq(messages.tenantId, T()),
        ),
      );
  }
}

// --- runs ------------------------------------------------------------------
export async function createRun(values: NewRun): Promise<Run> {
  const [r] = await db.insert(runs).values(values).returning();
  return r;
}

export async function updateRun(
  id: string,
  patch: Partial<NewRun>,
): Promise<void> {
  await db.update(runs).set(patch).where(eq(runs.id, id));
}

export async function getRun(id: string): Promise<Run | undefined> {
  const [r] = await db
    .select()
    .from(runs)
    .where(and(eq(runs.id, id), eq(runs.tenantId, T())))
    .limit(1);
  return r;
}

/**
 * The single sanctioned UNSCOPED run lookup (M8 §2.5): a background job runs
 * outside any request, so it re-establishes tenant context from the run row's
 * globally-unique id.
 */
export async function getRunUnscoped(id: string): Promise<Run | undefined> {
  const [r] = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
  return r;
}

export async function getLatestRun(
  type?: Run["type"],
): Promise<Run | undefined> {
  const rows = type
    ? await db
        .select()
        .from(runs)
        .where(and(eq(runs.tenantId, T()), eq(runs.type, type)))
        .orderBy(desc(runs.createdAt))
        .limit(1)
    : await db
        .select()
        .from(runs)
        .where(eq(runs.tenantId, T()))
        .orderBy(desc(runs.createdAt))
        .limit(1);
  return rows[0];
}

// --- suggestions -----------------------------------------------------------
export async function saveSuggestions(rows: NewSuggestion[]): Promise<void> {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(suggestions)
      .values(rows.slice(i, i + 200))
      .onConflictDoNothing();
  }
}

export interface CategorySummaryRow {
  categoryId: string | null;
  category: string;
  action: string;
  pending: number;
  approved: number;
  applied: number;
  rejected: number;
  important: number;
  total: number;
}

export async function getSuggestionSummary(): Promise<CategorySummaryRow[]> {
  const rows = await db
    .select({
      categoryId: suggestions.categoryId,
      category: categories.name,
      action: suggestions.suggestedAction,
      status: suggestions.status,
      important: suggestions.important,
      count: sql<number>`count(*)`,
    })
    .from(suggestions)
    .leftJoin(categories, eq(suggestions.categoryId, categories.id))
    .where(eq(suggestions.tenantId, T()))
    .groupBy(
      suggestions.categoryId,
      suggestions.suggestedAction,
      suggestions.status,
      suggestions.important,
    );

  const map = new Map<string, CategorySummaryRow>();
  for (const r of rows) {
    const key = r.category ?? "Other";
    const cur =
      map.get(key) ??
      ({
        categoryId: r.categoryId,
        category: key,
        action: r.action,
        pending: 0,
        approved: 0,
        applied: 0,
        rejected: 0,
        important: 0,
        total: 0,
      } satisfies CategorySummaryRow);
    const n = Number(r.count);
    cur.total += n;
    if (r.status === "pending") cur.pending += n;
    else if (r.status === "approved") cur.approved += n;
    else if (r.status === "applied") cur.applied += n;
    else if (r.status === "rejected") cur.rejected += n;
    if (r.important) cur.important += n;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export interface SuggestionRow {
  id: string;
  messageId: string;
  category: string | null;
  action: string;
  confidence: number | null;
  important: boolean | null;
  reasoning: string | null;
  status: string;
  from: string | null;
  fromName: string | null;
  subject: string | null;
}

export async function listSuggestions(opts: {
  category?: string;
  status?: SugStatus[];
  important?: boolean;
  limit?: number;
  offset?: number;
}): Promise<SuggestionRow[]> {
  const conds = [eq(suggestions.tenantId, T())];
  if (opts.status?.length) conds.push(inArray(suggestions.status, opts.status));
  if (opts.category) conds.push(eq(categories.name, opts.category));
  if (opts.important) conds.push(eq(suggestions.important, true));
  return db
    .select({
      id: suggestions.id,
      messageId: suggestions.messageId,
      category: categories.name,
      action: suggestions.suggestedAction,
      confidence: suggestions.confidence,
      important: suggestions.important,
      reasoning: suggestions.reasoning,
      status: suggestions.status,
      from: messages.fromAddress,
      fromName: messages.fromName,
      subject: messages.subject,
    })
    .from(suggestions)
    .innerJoin(messages, eq(suggestions.messageId, messages.id))
    .leftJoin(categories, eq(suggestions.categoryId, categories.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(suggestions.important), suggestions.confidence)
    .limit(opts.limit ?? 100)
    .offset(opts.offset ?? 0);
}

export async function bulkSetStatus(opts: {
  ids?: string[];
  category?: string;
  fromStatus?: SugStatus;
  toStatus: SugStatus;
}): Promise<void> {
  if (opts.ids?.length) {
    await db
      .update(suggestions)
      .set({ status: opts.toStatus })
      .where(
        and(inArray(suggestions.id, opts.ids), eq(suggestions.tenantId, T())),
      );
    return;
  }
  if (opts.category) {
    const [cat] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(eq(categories.name, opts.category), eq(categories.tenantId, T())),
      )
      .limit(1);
    if (!cat) return;
    const conds = [
      eq(suggestions.categoryId, cat.id),
      eq(suggestions.tenantId, T()),
    ];
    if (opts.fromStatus) conds.push(eq(suggestions.status, opts.fromStatus));
    await db
      .update(suggestions)
      .set({ status: opts.toStatus })
      .where(and(...conds));
  }
}

export interface ApprovedRow {
  id: string;
  messageId: string;
  action: string;
  category: string | null;
  gmailLabelId: string | null;
}

export async function getApproved(category?: string): Promise<ApprovedRow[]> {
  const conds = [
    eq(suggestions.status, "approved" as SugStatus),
    eq(suggestions.tenantId, T()),
  ];
  if (category) conds.push(eq(categories.name, category));
  return db
    .select({
      id: suggestions.id,
      messageId: suggestions.messageId,
      action: suggestions.suggestedAction,
      category: categories.name,
      gmailLabelId: categories.gmailLabelId,
    })
    .from(suggestions)
    .innerJoin(messages, eq(suggestions.messageId, messages.id))
    .leftJoin(categories, eq(suggestions.categoryId, categories.id))
    .where(and(...conds));
}

export async function setSuggestionApplied(
  id: string,
  ok: boolean,
  errorText?: string,
): Promise<void> {
  await db
    .update(suggestions)
    .set({
      status: ok ? "applied" : "failed",
      appliedAt: Date.now(),
      errorText: errorText ?? null,
    })
    .where(eq(suggestions.id, id));
}

// --- rules -----------------------------------------------------------------
export async function seedRules(): Promise<void> {
  const existing = await db
    .select({ name: rules.name })
    .from(rules)
    .where(and(eq(rules.origin, "builtin"), eq(rules.tenantId, T())));
  const have = new Set(existing.map((r) => r.name));
  const catMap = await getCategoryMap();
  const rows: NewRule[] = BUILTIN_RULES.filter((r) => !have.has(r.name)).map(
    (r) => ({
      name: r.name,
      description: r.description,
      type: "deterministic",
      theme: r.theme,
      origin: "builtin",
      status: "active",
      enabled: true,
      priority: r.priority,
      requiresApproval: true,
      conditionsJson: r.conditions,
      actionsJson: [r.outcome],
      categoryId: catMap.get(r.outcome.category) ?? null,
    }),
  );
  if (rows.length) await db.insert(rules).values(rows);
}

export async function getEnabledRules(): Promise<CompiledRule[]> {
  const rows = await db
    .select()
    .from(rules)
    .where(
      and(
        eq(rules.tenantId, T()),
        eq(rules.enabled, true),
        eq(rules.type, "deterministic"),
        eq(rules.status, "active"),
      ),
    )
    .orderBy(asc(rules.priority));
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      priority: r.priority,
      requiresApproval: r.requiresApproval,
      def: r.conditionsJson as RuleDefinition,
      outcome: (r.actionsJson as RuleOutcome[] | null)?.[0],
    }))
    .filter((r): r is CompiledRule => Boolean(r.def && r.outcome));
}

export async function listRules(): Promise<Rule[]> {
  return db
    .select()
    .from(rules)
    .where(eq(rules.tenantId, T()))
    .orderBy(asc(rules.priority));
}

export async function createRule(values: NewRule): Promise<Rule> {
  const [r] = await db.insert(rules).values(values).returning();
  return r;
}

export async function updateRule(
  id: string,
  patch: Partial<NewRule>,
): Promise<void> {
  await db
    .update(rules)
    .set({ ...patch, updatedAt: Date.now() })
    .where(and(eq(rules.id, id), eq(rules.tenantId, T())));
}

export async function deleteRule(id: string): Promise<void> {
  await db.delete(rules).where(and(eq(rules.id, id), eq(rules.tenantId, T())));
}

// --- AI-proposed rules (inbox analysis) ------------------------------------
export interface DomainStat {
  domain: string;
  count: number;
  topCategory: string;
  topAction: string;
  important: boolean;
}

/** Group classified mail by sender domain to find high-volume patterns. */
export async function getDomainAnalysis(minCount = 5): Promise<DomainStat[]> {
  const rows = await db
    .select({
      from: messages.fromAddress,
      category: categories.name,
      action: suggestions.suggestedAction,
      important: suggestions.important,
    })
    .from(suggestions)
    .innerJoin(messages, eq(suggestions.messageId, messages.id))
    .leftJoin(categories, eq(suggestions.categoryId, categories.id))
    .where(eq(suggestions.tenantId, T()));

  const byDomain = new Map<
    string,
    { count: number; cat: Map<string, number>; act: Map<string, number>; imp: number }
  >();
  for (const r of rows) {
    const dom = (r.from ?? "").split("@").pop()?.toLowerCase().trim();
    if (!dom) continue;
    const e =
      byDomain.get(dom) ?? { count: 0, cat: new Map(), act: new Map(), imp: 0 };
    e.count++;
    if (r.category) e.cat.set(r.category, (e.cat.get(r.category) ?? 0) + 1);
    if (r.action) e.act.set(r.action, (e.act.get(r.action) ?? 0) + 1);
    if (r.important) e.imp++;
    byDomain.set(dom, e);
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  return [...byDomain.entries()]
    .filter(([, e]) => e.count >= minCount)
    .map(([domain, e]) => ({
      domain,
      count: e.count,
      topCategory: top(e.cat) ?? "Other",
      topAction: top(e.act) ?? "label",
      important: e.imp > e.count / 2,
    }))
    .sort((a, b) => b.count - a.count);
}

/** Create `proposed` rules for high-volume domains not already covered. */
export async function proposeRules(minCount = 5): Promise<Rule[]> {
  const stats = await getDomainAnalysis(minCount);
  const existing = await db
    .select()
    .from(rules)
    .where(eq(rules.tenantId, T()));
  const covered = new Set<string>();
  for (const r of existing) {
    const def = r.conditionsJson as RuleDefinition | null;
    for (const c of def?.conditions ?? []) {
      if (c.field === "fromDomain" && c.value) covered.add(c.value.toLowerCase());
    }
  }
  const catMap = await getCategoryMap();
  const toInsert: NewRule[] = [];
  for (const s of stats) {
    if (covered.has(s.domain)) continue;
    covered.add(s.domain);
    toInsert.push({
      name: `Mail from ${s.domain}`,
      description: `${s.count} emails from ${s.domain}, mostly ${s.topCategory}.`,
      type: "deterministic",
      theme: "custom",
      origin: "proposed",
      status: "proposed",
      enabled: false,
      priority: 80,
      requiresApproval: true,
      conditionsJson: {
        match: "any",
        conditions: [{ field: "fromDomain", op: "contains", value: s.domain }],
      },
      actionsJson: [
        { category: s.topCategory, action: s.topAction, important: s.important },
      ],
      categoryId: catMap.get(s.topCategory) ?? null,
      metricsJson: { observed: s.count },
    });
  }
  if (toInsert.length) await db.insert(rules).values(toInsert);
  return db
    .select()
    .from(rules)
    .where(and(eq(rules.status, "proposed"), eq(rules.tenantId, T())))
    .orderBy(desc(rules.createdAt));
}

// --- settings (one row per tenant; id === tenantId) ------------------------
export async function getSettings(): Promise<Settings | undefined> {
  const [s] = await db
    .select()
    .from(settings)
    .where(eq(settings.id, T()))
    .limit(1);
  return s;
}

export async function upsertSettings(
  patch: Partial<typeof settings.$inferInsert>,
): Promise<void> {
  await db
    .insert(settings)
    .values({ id: T(), ...patch })
    .onConflictDoUpdate({
      target: settings.id,
      set: { ...patch, updatedAt: Date.now() },
    });
}

// --- extractions -----------------------------------------------------------
export interface CandidateMessage {
  id: string;
  from: string | null;
  subject: string | null;
}

/** Classified messages in the given categories not yet extracted for `kind`. */
export async function getCandidateMessages(
  categoryNames: string[],
  kind: string,
  limit: number,
): Promise<CandidateMessage[]> {
  const already = await db
    .select({ id: extractions.messageId })
    .from(extractions)
    .where(and(eq(extractions.kind, kind), eq(extractions.tenantId, T())));
  const skip = new Set(already.map((e) => e.id));
  const rows = await db
    .select({
      id: messages.id,
      from: messages.fromAddress,
      subject: messages.subject,
    })
    .from(suggestions)
    .innerJoin(messages, eq(suggestions.messageId, messages.id))
    .innerJoin(categories, eq(suggestions.categoryId, categories.id))
    .where(
      and(
        inArray(categories.name, categoryNames),
        eq(suggestions.tenantId, T()),
      ),
    )
    .orderBy(desc(messages.receivedAt))
    .limit(limit * 4);

  const seen = new Set<string>();
  const out: CandidateMessage[] = [];
  for (const r of rows) {
    if (seen.has(r.id) || skip.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

export async function saveExtraction(
  messageId: string,
  kind: string,
  fields: Record<string, string>,
): Promise<void> {
  await db
    .insert(extractions)
    .values({ messageId, kind, fieldsJson: fields })
    .onConflictDoUpdate({
      target: [extractions.messageId, extractions.kind],
      set: { fieldsJson: fields },
    });
}

export interface ExtractionRow {
  id: string;
  messageId: string;
  fields: Record<string, string>;
  from: string | null;
  subject: string | null;
  receivedAt: number | null;
}

export async function getExtractions(
  kind: string,
  limit = 200,
): Promise<ExtractionRow[]> {
  const rows = await db
    .select({
      id: extractions.id,
      messageId: extractions.messageId,
      fields: extractions.fieldsJson,
      from: messages.fromAddress,
      subject: messages.subject,
      receivedAt: messages.receivedAt,
    })
    .from(extractions)
    .innerJoin(messages, eq(extractions.messageId, messages.id))
    .where(and(eq(extractions.kind, kind), eq(extractions.tenantId, T())))
    .orderBy(desc(extractions.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    ...r,
    fields: (r.fields ?? {}) as Record<string, string>,
  }));
}
