import type { ModelProvider } from "@/lib/classify/model";

export interface DraftInput {
  from: string;
  subject: string;
  body?: string;
  snippet?: string;
}

/** Generate a concise reply body for an email. Output is a draft only. */
export async function generateDraft(
  model: ModelProvider,
  msg: DraftInput,
  instruction?: string,
): Promise<string> {
  const system =
    "You draft a concise, polite email reply on behalf of the user. " +
    (instruction ? `Follow this instruction: ${instruction}. ` : "") +
    "Write only the reply body — no subject line, no quoted original. " +
    "Keep it short, friendly and professional. Use a placeholder like [Your name] " +
    "only if a sign-off is natural. Return JSON with a single field \"reply\".";
  const content = (msg.body ?? msg.snippet ?? "")
    .replace(/\s+/g, " ")
    .slice(0, 3000);
  const user = `Draft a reply to this email.\nFrom: ${msg.from}\nSubject: ${msg.subject}\n\n${content}`;
  const schema = {
    type: "object",
    properties: { reply: { type: "string" } },
    required: ["reply"],
    additionalProperties: false,
  };
  const obj = (await model.generateStructured(system, user, schema, {
    maxTokens: 700,
  })) as { reply?: string } | null;
  return (obj?.reply ?? "").trim();
}
