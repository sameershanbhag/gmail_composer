import { TAXONOMY } from "./taxonomy";

export interface PromptItem {
  index: number;
  from: string;
  subject: string;
  signals: string; // header summary from heuristics
  snippet?: string;
}

/** Stable, byte-identical system prompt → KV-cache prefix reuse across batches. */
export function buildSystemPrompt(): string {
  const defs = TAXONOMY.map((c) => `- ${c.name}: ${c.description}.`).join("\n");
  return [
    "You are an email classifier. Assign each email to exactly ONE category:",
    defs,
    "",
    "For each email, first write one short 'think' sentence justifying the label,",
    "then the 'category', a 'confidence' from 0 to 1, and 'important' (true ONLY if",
    "the email needs the user's personal attention — e.g. security alerts, a human",
    "awaiting a reply, bills/invoices due, interviews). Promotions, newsletters and",
    "routine automated notifications are NOT important.",
    "Return a JSON object {\"results\": [...]} with one entry per email index.",
  ].join("\n");
}

export function buildUserPrompt(items: PromptItem[]): string {
  const lines = items.map((it) => {
    const parts = [
      `[${it.index}]`,
      `From: ${it.from}`,
      `Subject: ${it.subject || "(no subject)"}`,
      `Signals: ${it.signals}`,
    ];
    if (it.snippet) parts.push(`Snippet: ${it.snippet}`);
    return parts.join("\n");
  });
  return `Classify these ${items.length} email(s). Return a result for EVERY index.\n\n${lines.join(
    "\n\n",
  )}`;
}
