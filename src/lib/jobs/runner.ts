import * as repo from "@/lib/db/repo";
import { connectionToProvider } from "@/lib/email/adapter";
import { classifyInbox } from "@/lib/classify/classifier";
import {
  getModelConfig,
  resolveModelProvider,
} from "@/lib/classify/provider-config";
import { defaultActionFor } from "@/lib/classify/actions";
import {
  EXTRACTION_KINDS,
  extractFromMessage,
  type ExtractionKind,
} from "@/lib/classify/extract";
import { evaluateRules } from "@/lib/rules/engine";
import type { EmailMessage } from "@/lib/email/types";
import type { NewRun, NewSuggestion } from "@/lib/db/schema";

/** In-process registry of running jobs (local-first; one Node process). */
const running = new Map<string, { cancel: boolean }>();

export function cancelRun(runId: string): boolean {
  const r = running.get(runId);
  if (r) {
    r.cancel = true;
    return true;
  }
  return false;
}

function progress(runId: string, patch: Partial<NewRun>): void {
  void repo
    .updateRun(runId, { ...patch, heartbeatAt: Date.now() })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Scan = import unread metadata → classify → write pending suggestions
// ---------------------------------------------------------------------------
export async function startScan(
  runId: string,
  params: { connectionId: string; limit: number },
): Promise<void> {
  running.set(runId, { cancel: false });
  try {
    await repo.updateRun(runId, {
      status: "running",
      startedAt: Date.now(),
    });
    const conn = await repo.getConnection(params.connectionId);
    if (!conn) throw new Error("connection not found");
    const provider = await connectionToProvider(conn);

    // Phase 1 — import unread metadata (no bodies)
    const msgs: EmailMessage[] = [];
    let token: string | undefined;
    while (msgs.length < params.limit) {
      if (running.get(runId)?.cancel) break;
      const r = await provider.search({
        query: "is:unread",
        pageToken: token,
        maxResults: Math.min(200, params.limit - msgs.length),
      });
      msgs.push(...r.messages);
      await repo.saveMessages(conn.id, r.messages);
      progress(runId, { processed: 0, total: msgs.length });
      token = r.nextPageToken;
      if (!token || r.messages.length === 0) break;
    }
    await repo.updateRun(runId, { total: msgs.length });

    if (running.get(runId)?.cancel) {
      await provider.close();
      return finish(runId, "cancelled");
    }

    // Phase 2 — deterministic rules first (free), then the LLM on the rest
    const catMap = await repo.getCategoryMap();
    const ruleDefs = await repo.getEnabledRules();
    const rows: NewSuggestion[] = [];
    const classifiedIds: string[] = [];
    const remaining: EmailMessage[] = [];

    for (const m of msgs) {
      const hit = ruleDefs.length ? evaluateRules(m, ruleDefs) : null;
      if (hit) {
        rows.push({
          messageId: m.id,
          runId,
          categoryId: catMap.get(hit.outcome.category) ?? null,
          suggestedAction: hit.outcome.action,
          source: "rule",
          ruleId: hit.id,
          confidence: 1,
          reasoning: `Rule: ${hit.name}`,
          important: hit.outcome.important ?? false,
          groupKey: null,
          status: "pending",
        });
        classifiedIds.push(m.id);
      } else {
        remaining.push(m);
      }
    }
    const ruleResolved = classifiedIds.length;
    progress(runId, { processed: ruleResolved, total: msgs.length });

    if (remaining.length > 0) {
      const model = await resolveModelProvider();
      const cfg = await getModelConfig();
      await repo.updateRun(runId, { modelId: cfg.model });

      const remainingCount = remaining.length;
      const { outcomes } = await classifyInbox(model, remaining, {
        batchSize: 10,
        concurrency: 2,
        onProgress: (done, total) => {
          const llmDone = total ? (done / total) * remainingCount : 0;
          progress(runId, {
            processed: ruleResolved + Math.round(llmDone),
            total: msgs.length,
            progress: msgs.length
              ? (ruleResolved + llmDone) / msgs.length
              : 0,
          });
        },
      });
      for (const o of outcomes.values()) {
        rows.push({
          messageId: o.messageId,
          runId,
          categoryId: catMap.get(o.category) ?? null,
          suggestedAction: defaultActionFor(o.category),
          source: o.source === "heuristic" ? "heuristic" : "ai",
          confidence: o.confidence,
          reasoning: o.think ?? null,
          important: o.important,
          groupKey: o.groupKey || null,
          status: "pending",
        });
        classifiedIds.push(o.messageId);
      }
    }

    await repo.saveSuggestions(rows);
    await repo.markClassified(classifiedIds);

    await provider.close();
    await finish(runId, "completed", classifiedIds.length);
  } catch (err) {
    await fail(runId, err);
  }
}

// ---------------------------------------------------------------------------
// Apply = execute approved suggestions against Gmail (label / archive / trash)
// ---------------------------------------------------------------------------
export async function startApply(
  runId: string,
  params: { connectionId: string; category?: string },
): Promise<void> {
  running.set(runId, { cancel: false });
  try {
    await repo.updateRun(runId, { status: "running", startedAt: Date.now() });
    const conn = await repo.getConnection(params.connectionId);
    if (!conn) throw new Error("connection not found");
    const provider = await connectionToProvider(conn);

    const approved = await repo.getApproved(params.category);
    await repo.updateRun(runId, { total: approved.length });

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    for (const s of approved) {
      if (running.get(runId)?.cancel) break;
      try {
        const label = s.gmailLabelId ?? `Triage/${s.category ?? "Other"}`;
        await provider.applyLabel(s.messageId, label);
        if (s.action === "archive") await provider.archive(s.messageId);
        else if (s.action === "trash") await provider.trash(s.messageId);
        await repo.setSuggestionApplied(s.id, true);
        succeeded++;
      } catch (err) {
        await repo.setSuggestionApplied(s.id, false, (err as Error).message);
        failed++;
      }
      processed++;
      if (processed % 5 === 0 || processed === approved.length) {
        progress(runId, {
          processed,
          succeeded,
          failed,
          progress: approved.length ? processed / approved.length : 1,
        });
      }
    }

    await provider.close();
    await repo.updateRun(runId, {
      status: "completed",
      processed,
      succeeded,
      failed,
      progress: 1,
      finishedAt: Date.now(),
    });
    running.delete(runId);
  } catch (err) {
    await fail(runId, err);
  }
}

// ---------------------------------------------------------------------------
// Extract = pull structured fields (OTP, receipt, shipping, bill) from bodies
// ---------------------------------------------------------------------------
export async function startExtract(
  runId: string,
  params: { connectionId: string; kind: ExtractionKind; limit: number },
): Promise<void> {
  running.set(runId, { cancel: false });
  try {
    await repo.updateRun(runId, { status: "running", startedAt: Date.now() });
    const def = EXTRACTION_KINDS[params.kind];
    if (!def) throw new Error("unknown extraction kind");
    const conn = await repo.getConnection(params.connectionId);
    if (!conn) throw new Error("connection not found");
    const provider = await connectionToProvider(conn);
    const model = await resolveModelProvider();

    const candidates = await repo.getCandidateMessages(
      def.categories,
      params.kind,
      params.limit,
    );
    await repo.updateRun(runId, { total: candidates.length });

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    for (const m of candidates) {
      if (running.get(runId)?.cancel) break;
      try {
        const full = await provider.getMessage(m.id, { format: "full" });
        const fields = await extractFromMessage(
          model,
          {
            from: full.from,
            subject: full.subject,
            snippet: full.snippet,
            body: full.text,
          },
          def,
        );
        if (fields) {
          await repo.saveExtraction(m.id, params.kind, fields);
          succeeded++;
        }
      } catch {
        failed++;
      }
      processed++;
      if (processed % 3 === 0 || processed === candidates.length) {
        progress(runId, {
          processed,
          succeeded,
          failed,
          progress: candidates.length ? processed / candidates.length : 1,
        });
      }
    }

    await provider.close();
    await repo.updateRun(runId, {
      status: "completed",
      processed,
      succeeded,
      failed,
      progress: 1,
      finishedAt: Date.now(),
    });
    running.delete(runId);
  } catch (err) {
    await fail(runId, err);
  }
}

async function finish(
  runId: string,
  status: "completed" | "cancelled",
  succeeded?: number,
): Promise<void> {
  await repo.updateRun(runId, {
    status,
    succeeded,
    progress: status === "completed" ? 1 : undefined,
    finishedAt: Date.now(),
  });
  running.delete(runId);
}

async function fail(runId: string, err: unknown): Promise<void> {
  await repo.updateRun(runId, {
    status: "failed",
    errorText: (err as Error).message,
    finishedAt: Date.now(),
  });
  running.delete(runId);
}
