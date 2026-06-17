import { evaluateRules, type CompiledRule } from "@/lib/rules/engine";
import { BUILTIN_RULES } from "@/lib/rules/builtins";
import type { EmailMessage } from "@/lib/email/types";

const compiled: CompiledRule[] = BUILTIN_RULES.map((r, i) => ({
  id: String(i),
  name: r.name,
  priority: r.priority,
  requiresApproval: true,
  def: r.conditions,
  outcome: r.outcome,
})).sort((a, b) => a.priority - b.priority);

const base: Omit<EmailMessage, "from" | "subject" | "headers"> = {
  id: "x",
  to: [],
  labelIds: [],
  date: "",
  unread: true,
  hasAttachments: false,
};

const samples: Partial<EmailMessage>[] = [
  { from: "deals@store.com", subject: "50% off — sale ends tonight!", headers: { "list-unsubscribe": "<x>" } },
  { from: "notifications@github.com", subject: "PR #42 review requested", headers: {} },
  { from: "security@paypal.com", subject: "New sign-in to your account", headers: {} },
  { from: "no-reply@amazon.com", subject: "Your order receipt #112-555", headers: {} },
  { from: "news@substack.com", subject: "The Weekly Digest", headers: { "list-id": "<news.substack>" } },
  { from: "jobs@linkedin.com", subject: "5 new jobs for you", headers: {} },
  { from: "bank@hdfc.com", subject: "Your account e-statement is ready", headers: {} },
  { from: "auth@service.com", subject: "Your one-time code is 442019", headers: {} },
  { from: "friend@gmail.com", subject: "lunch tomorrow?", headers: {} },
];

for (const s of samples) {
  const msg = { ...base, ...s } as EmailMessage;
  const hit = evaluateRules(msg, compiled);
  console.log(
    `  ${(s.subject ?? "").slice(0, 38).padEnd(40)} -> ${
      hit ? `${hit.name} (${hit.outcome.category}/${hit.outcome.action})` : "(no rule → LLM)"
    }`,
  );
}
