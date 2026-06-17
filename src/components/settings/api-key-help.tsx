import { ExternalLink, KeyRound } from "lucide-react";

interface ProviderGuide {
  name: string;
  url: string;
  free?: boolean;
  steps: string[];
  note: string;
}

const PROVIDERS: ProviderGuide[] = [
  {
    name: "Local — Ollama / LM Studio",
    url: "https://ollama.com",
    free: true,
    steps: [
      "Install Ollama (ollama.com) or LM Studio",
      "Pull a model, e.g. `ollama pull qwen2.5:7b-instruct`",
      "Keep it running (Ollama → :11434, LM Studio → :1234)",
      "Above, choose Provider → Local — no key needed",
    ],
    note: "$0 and fully private — your mail never leaves your machine.",
  },
  {
    name: "OpenRouter",
    url: "https://openrouter.ai/keys",
    steps: [
      "Sign in at openrouter.ai",
      "Open Keys → Create Key, copy it (starts with sk-or-…)",
      "Above, choose Provider → OpenRouter and paste the key",
      "Pick a model like anthropic/claude-3.5-haiku",
    ],
    note: "One key unlocks Claude, GPT, Llama and hundreds more.",
  },
  {
    name: "OpenAI",
    url: "https://platform.openai.com/api-keys",
    steps: [
      "Sign in at platform.openai.com",
      "Create new secret key, copy it (starts with sk-…)",
      "Above, choose Provider → OpenAI and paste the key",
      "Default model gpt-4o-mini is cheap + reliable",
    ],
    note: "~$0.15 per 1M tokens on gpt-4o-mini — pennies for a full inbox.",
  },
  {
    name: "Anthropic (Claude)",
    url: "https://console.anthropic.com/settings/keys",
    steps: [
      "Sign in at console.anthropic.com",
      "Settings → API Keys → Create Key (starts with sk-ant-…)",
      "Above, choose Provider → Anthropic and paste the key",
      "Uses Anthropic's OpenAI-compatible endpoint",
    ],
    note: "Claude direct. (A Pro/Max subscription can't be used here — API key only.)",
  },
];

export function ApiKeyHelp() {
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-medium">
        <KeyRound aria-hidden="true" className="h-4 w-4" />
        How do I get an API key?
      </h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Bring your own — pick any provider below. Local is free; the cloud ones
        cost cents and need only a key.
      </p>
      <div className="space-y-2">
        {PROVIDERS.map((p) => (
          <details
            key={p.name}
            className="group rounded-lg border bg-background/40 px-3 py-2"
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium">
              <span className="transition-transform group-open:rotate-90">›</span>
              {p.name}
              {p.free && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  free
                </span>
              )}
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                Get key <ExternalLink aria-hidden="true" className="h-3 w-3" />
              </a>
            </summary>
            <ol className="mt-2 ml-1 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              {p.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted-foreground/80">{p.note}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
