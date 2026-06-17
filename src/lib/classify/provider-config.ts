import { env } from "@/lib/env";
import * as repo from "@/lib/db/repo";
import { getSecretStore } from "@/lib/secrets/store";
import { getTenantId } from "@/lib/auth/context";
import { createModelProvider, type ModelProvider } from "./model";

// Per-tenant so each user's API key is isolated.
const modelSecretRef = () => `model:apiKey:${getTenantId()}`;

export type ProviderKindId =
  | "local"
  | "openai"
  | "openrouter"
  | "anthropic"
  | "custom";

export interface ModelPreset {
  label: string;
  baseURL: string;
  model: string;
  needsKey: boolean;
  hint?: string;
}

export const MODEL_PRESETS: Record<ProviderKindId, ModelPreset> = {
  local: {
    label: "Local (Ollama / LM Studio)",
    baseURL: env.LOCAL_AI_BASE_URL,
    model: env.LOCAL_AI_MODEL,
    needsKey: false,
    hint: "Free + private. Runs on your machine.",
  },
  openai: {
    label: "OpenAI",
    baseURL: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    needsKey: true,
    hint: "Cheap + reliable structured output.",
  },
  openrouter: {
    label: "OpenRouter (Claude, GPT, Llama…)",
    baseURL: "https://openrouter.ai/api/v1",
    model: "anthropic/claude-3.5-haiku",
    needsKey: true,
    hint: "One key, hundreds of models — incl. Claude.",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    baseURL: "https://api.anthropic.com/v1",
    model: "claude-3-5-haiku-latest",
    needsKey: true,
    hint: "Uses Anthropic's OpenAI-compatible endpoint.",
  },
  custom: {
    label: "Custom OpenAI-compatible",
    baseURL: "",
    model: "",
    needsKey: true,
    hint: "Any OpenAI-compatible API (Groq, Together, vLLM…).",
  },
};

export interface ModelConfig {
  kind: ProviderKindId;
  baseURL: string;
  model: string;
  hasApiKey: boolean;
}

export async function getModelConfig(): Promise<ModelConfig> {
  const s = await repo.getSettings();
  const raw = (s?.modelConfigJson ?? undefined) as
    | { kind?: ProviderKindId; baseURL?: string; model?: string }
    | undefined;
  const kind = raw?.kind ?? "local";
  const preset = MODEL_PRESETS[kind] ?? MODEL_PRESETS.local;
  const hasApiKey = Boolean(await getSecretStore().get(modelSecretRef()));
  return {
    kind,
    baseURL: raw?.baseURL || preset.baseURL,
    model: raw?.model || preset.model,
    hasApiKey,
  };
}

export async function saveModelConfig(
  cfg: { kind: ProviderKindId; baseURL: string; model: string },
  apiKey?: string,
): Promise<void> {
  await repo.upsertSettings({
    modelConfigJson: { kind: cfg.kind, baseURL: cfg.baseURL, model: cfg.model },
    defaultModel: cfg.model,
  });
  if (apiKey !== undefined) {
    const store = getSecretStore();
    if (apiKey) await store.set(modelSecretRef(), apiKey);
    else await store.delete(modelSecretRef());
  }
}

/** Build a ModelProvider from a config (uses the stored key unless one is given). */
export async function buildProvider(cfg: {
  kind: ProviderKindId;
  baseURL: string;
  model: string;
  apiKey?: string;
}): Promise<ModelProvider> {
  const apiKey =
    cfg.apiKey ?? (await getSecretStore().get(modelSecretRef())) ?? undefined;
  return createModelProvider({
    kind: cfg.kind === "local" ? "local" : "cloud",
    id: cfg.kind,
    baseURL: cfg.baseURL,
    model: cfg.model,
    apiKey,
  });
}

/** The provider the scan should use, resolved from saved settings. */
export async function resolveModelProvider(): Promise<ModelProvider> {
  const cfg = await getModelConfig();
  return buildProvider(cfg);
}
