import type { EmailMessage } from "@/lib/email/types";
import { headerSummary, runHeuristics } from "./heuristics";
import { groupMessages } from "./grouping";
import type { ModelProvider } from "./model";
import type { PromptItem } from "./prompt";
import type { Category } from "./taxonomy";

export interface ClassificationOutcome {
  messageId: string;
  category: Category;
  confidence: number;
  important: boolean;
  source: "heuristic" | "llm";
  groupKey: string;
  groupSize: number;
  think?: string;
}

export interface ClassifyStats {
  total: number;
  heuristicResolved: number;
  groups: number;
  llmReps: number;
  llmBatches: number;
  failures: number;
  ms: number;
}

export interface ClassifyOptions {
  batchSize?: number;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const ret = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      while (true) {
        const i = next++;
        if (i >= items.length) break;
        ret[i] = await fn(items[i], i);
      }
    },
  );
  await Promise.all(workers);
  return ret;
}

export async function classifyInbox(
  provider: ModelProvider,
  messages: EmailMessage[],
  opts: ClassifyOptions = {},
): Promise<{ outcomes: Map<string, ClassificationOutcome>; stats: ClassifyStats }> {
  const t0 = Date.now();
  const batchSize = opts.batchSize ?? 10;
  const concurrency = opts.concurrency ?? 2;
  const outcomes = new Map<string, ClassificationOutcome>();

  // Stage A — heuristics
  const deferred: { m: EmailMessage; signals: string; important: boolean }[] = [];
  let heuristicResolved = 0;
  for (const m of messages) {
    const h = runHeuristics(m);
    if (h.category && h.strength >= 0.8) {
      heuristicResolved++;
      outcomes.set(m.id, {
        messageId: m.id,
        category: h.category,
        confidence: h.strength,
        important: h.important,
        source: "heuristic",
        groupKey: "",
        groupSize: 1,
        think: h.signals.join("; "),
      });
    } else {
      deferred.push({ m, signals: headerSummary(h), important: h.important });
    }
  }

  // Stage B — group the deferred messages; one representative per group
  const groups = groupMessages(deferred.map((d) => d.m));
  const signalsById = new Map(deferred.map((d) => [d.m.id, d]));
  const reps = groups.map((g) => g.representative);

  const promptItems: PromptItem[] = reps.map((rep, i) => ({
    index: i,
    from: rep.fromName ? `${rep.fromName} <${rep.from}>` : rep.from,
    subject: rep.subject,
    signals: signalsById.get(rep.id)?.signals ?? "none",
    snippet: rep.snippet,
  }));

  // Stage C — batched LLM labeling of representatives
  const batches = chunk(promptItems, batchSize);
  const resultByIndex = new Map<number, { category: Category; confidence: number; important: boolean; think?: string }>();
  let failures = 0;
  let done = 0;

  await mapLimit(batches, concurrency, async (batch) => {
    try {
      const results = await provider.classifyBatch(batch);
      for (const r of results) {
        resultByIndex.set(r.index, {
          category: r.category,
          confidence: r.confidence,
          important: r.important,
          think: r.think,
        });
      }
      // Any indices the model skipped → mark for fallback
      for (const it of batch) {
        if (!resultByIndex.has(it.index)) {
          failures++;
          resultByIndex.set(it.index, {
            category: "Other",
            confidence: 0,
            important: false,
            think: "model skipped this item",
          });
        }
      }
    } catch {
      for (const it of batch) {
        failures++;
        resultByIndex.set(it.index, {
          category: "Other",
          confidence: 0,
          important: false,
          think: "classification failed",
        });
      }
    }
    done += batch.length;
    opts.onProgress?.(done, promptItems.length);
  });

  // Stage D/E — fan results out to all group members; merge heuristic importance
  groups.forEach((g, i) => {
    const r = resultByIndex.get(i) ?? {
      category: "Other" as Category,
      confidence: 0,
      important: false,
    };
    for (const member of g.members) {
      const deferredImportant = signalsById.get(member.id)?.important ?? false;
      outcomes.set(member.id, {
        messageId: member.id,
        category: r.category,
        confidence: r.confidence,
        important: r.important || deferredImportant,
        source: "llm",
        groupKey: g.key,
        groupSize: g.members.length,
        think: r.think,
      });
    }
  });

  return {
    outcomes,
    stats: {
      total: messages.length,
      heuristicResolved,
      groups: groups.length,
      llmReps: reps.length,
      llmBatches: batches.length,
      failures,
      ms: Date.now() - t0,
    },
  };
}
