import {
  ClassificationBatchSchema,
  type ClassificationItem,
  classificationJsonSchema,
} from "./schema";
import { buildSystemPrompt, buildUserPrompt, type PromptItem } from "./prompt";

export type ModelProviderKind = "local" | "claude" | "cloud";

export interface ModelProviderConfig {
  kind: ModelProviderKind;
  id: string;
  baseURL: string; // OpenAI-compatible, e.g. http://127.0.0.1:1234/v1
  model: string;
  apiKey?: string;
  requestTimeoutMs?: number;
}

export interface ModelProvider {
  readonly kind: ModelProviderKind;
  readonly id: string;
  /** Classify one batch in a single request; returns one item per input index. */
  classifyBatch(items: PromptItem[]): Promise<ClassificationItem[]>;
  /** Generic structured generation against a JSON schema (extraction, compose). */
  generateStructured(
    system: string,
    user: string,
    jsonSchema: Record<string, unknown>,
    opts?: { maxTokens?: number },
  ): Promise<unknown>;
  healthCheck(): Promise<{ ok: boolean; detail?: string }>;
}

/** Pull the first balanced JSON object out of a string (tolerant of prose/markdown). */
export function extractJsonObject(s: string | null | undefined): unknown {
  if (!s) return null;
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Local provider for OpenAI-compatible servers (LM Studio / Ollama).
 *
 * Handles the LM Studio reasoning-model quirk where strict-schema JSON is
 * returned in `message.reasoning_content` while `message.content` is empty.
 */
export class LocalModelProvider implements ModelProvider {
  readonly kind: ModelProviderKind;
  readonly id: string;
  private readonly baseURL: string;
  private readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(cfg: ModelProviderConfig) {
    this.kind = cfg.kind;
    this.id = cfg.id;
    this.baseURL = cfg.baseURL.replace(/\/$/, "");
    this.model = cfg.model;
    this.apiKey = cfg.apiKey || "lm-studio"; // dummy key required by the SDK/server
    this.timeoutMs = cfg.requestTimeoutMs ?? 120_000;
  }

  async healthCheck(): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseURL}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok)
        return {
          ok: false,
          detail: `HTTP ${res.status}${res.status === 401 ? " — check API key" : ""}`,
        };
      const json = (await res.json()) as { data?: { id: string }[] };
      const ids = (json.data ?? []).map((m) => m.id);
      const present = ids.includes(this.model);
      // Local servers list a few loaded models (strict); cloud lists many (lenient).
      const ok = present || ids.length > 20;
      return {
        ok,
        detail: present
          ? `model "${this.model}" available`
          : ids.length > 20
            ? `endpoint OK (${ids.length} models available)`
            : `model "${this.model}" not loaded (have: ${ids.slice(0, 6).join(", ") || "none"})`,
      };
    } catch (err) {
      return { ok: false, detail: (err as Error).message };
    }
  }

  async generateStructured(
    system: string,
    user: string,
    jsonSchema: Record<string, unknown>,
    opts?: { maxTokens?: number },
  ): Promise<unknown> {
    const body = {
      model: this.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "structured", strict: true, schema: jsonSchema },
      },
      temperature: 0,
      max_tokens: opts?.maxTokens ?? 800,
    };
    const res = await fetch(`${this.baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Model HTTP ${res.status}: ${await res.text()}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string; reasoning_content?: string } }[];
    };
    const msg = json.choices?.[0]?.message;
    // LM Studio reasoning models return strict JSON in reasoning_content.
    const raw =
      msg?.content && msg.content.trim() ? msg.content : msg?.reasoning_content;
    return extractJsonObject(raw);
  }

  async classifyBatch(items: PromptItem[]): Promise<ClassificationItem[]> {
    if (items.length === 0) return [];
    const obj = await this.generateStructured(
      buildSystemPrompt(),
      buildUserPrompt(items),
      classificationJsonSchema(),
      { maxTokens: Math.min(120 + items.length * 90, 4000) },
    );
    const parsed = ClassificationBatchSchema.safeParse(obj);
    if (!parsed.success) {
      throw new Error("Could not parse classification response");
    }
    return parsed.data.results;
  }
}

/** The prohibited Claude *subscription* path — present for forward-compat only. */
export class ClaudeMaxSubscriptionProvider implements ModelProvider {
  readonly kind: ModelProviderKind = "claude";
  readonly id = "claude-max";
  private deny(): never {
    throw new Error(
      "Using a Claude Pro/Max subscription to power an app is not permitted by Anthropic's terms. " +
        "Choose a local model (free) or add a Claude API key (BYOK) instead.",
    );
  }
  async classifyBatch(): Promise<ClassificationItem[]> {
    return this.deny();
  }
  async generateStructured(): Promise<unknown> {
    return this.deny();
  }
  async healthCheck() {
    return {
      ok: false,
      detail: "subscription path disabled (ToS) — use local or an API key",
    };
  }
}

export function createModelProvider(cfg: ModelProviderConfig): ModelProvider {
  // cloud/claude (BYOK) will route through the AI SDK in a later milestone.
  return new LocalModelProvider(cfg);
}
