import crypto from "node:crypto";
import type { EmailMessage } from "@/lib/email/types";

/**
 * Stage B — collapse near-duplicate bulk mail into groups so one representative
 * is classified by the LLM and the label fans out to all members.
 * group_key = sha1(sender_domain | normalized_subject_template)
 */

export function senderDomain(from: string): string {
  const at = from.lastIndexOf("@");
  return at >= 0 ? from.slice(at + 1).toLowerCase().trim() : from.toLowerCase();
}

/** Replace volatile tokens so "Order #1234" and "Order #5678" share a template. */
export function subjectTemplate(subject: string): string {
  return (subject || "")
    .toLowerCase()
    .replace(/^(re|fwd|fw):\s*/g, "")
    .replace(/\b[a-f0-9]{8,}\b/g, "<id>") // hex ids / tokens
    .replace(/\b\d[\d,.]*\b/g, "#") // numbers / amounts
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function groupKey(m: EmailMessage): string {
  const key = `${senderDomain(m.from)}|${subjectTemplate(m.subject)}`;
  return crypto.createHash("sha1").update(key).digest("hex");
}

export interface MessageGroup {
  key: string;
  members: EmailMessage[];
  representative: EmailMessage;
}

export function groupMessages(messages: EmailMessage[]): MessageGroup[] {
  const map = new Map<string, EmailMessage[]>();
  for (const m of messages) {
    const k = groupKey(m);
    const arr = map.get(k);
    if (arr) arr.push(m);
    else map.set(k, [m]);
  }
  return Array.from(map.entries()).map(([key, members]) => ({
    key,
    members,
    representative: members[0],
  }));
}
