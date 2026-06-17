import type { EmailMessage } from "@/lib/email/types";
import { senderDomain } from "@/lib/classify/grouping";
import type { Condition, RuleDefinition, RuleOutcome } from "./types";

export interface CompiledRule {
  id: string;
  name: string;
  priority: number;
  requiresApproval: boolean;
  def: RuleDefinition;
  outcome: RuleOutcome;
}

function fieldValue(m: EmailMessage, c: Condition): string {
  switch (c.field) {
    case "from":
      return m.from ?? "";
    case "fromDomain":
      return senderDomain(m.from ?? "");
    case "subject":
      return m.subject ?? "";
    case "to":
      return (m.to ?? []).join(", ");
    case "header":
      return m.headers?.[(c.headerName ?? "").toLowerCase()] ?? "";
    case "anyHeader":
      return Object.values(m.headers ?? {}).join(" ");
    default:
      return "";
  }
}

function testCondition(m: EmailMessage, c: Condition): boolean {
  const raw = fieldValue(m, c);
  if (c.op === "exists") return raw.trim().length > 0;
  const value = c.value ?? "";
  if (c.op === "regex") {
    try {
      return new RegExp(value, c.caseSensitive ? "" : "i").test(raw);
    } catch {
      return false;
    }
  }
  const hay = c.caseSensitive ? raw : raw.toLowerCase();
  const needle = c.caseSensitive ? value : value.toLowerCase();
  switch (c.op) {
    case "contains":
      return hay.includes(needle);
    case "equals":
      return hay === needle;
    case "startsWith":
      return hay.startsWith(needle);
    case "endsWith":
      return hay.endsWith(needle);
    default:
      return false;
  }
}

export function matchRule(m: EmailMessage, def: RuleDefinition): boolean {
  if (!def?.conditions?.length) return false;
  return def.match === "all"
    ? def.conditions.every((c) => testCondition(m, c))
    : def.conditions.some((c) => testCondition(m, c));
}

/** First matching rule wins (rules must be pre-sorted by priority ascending). */
export function evaluateRules(
  m: EmailMessage,
  rules: CompiledRule[],
): CompiledRule | null {
  for (const r of rules) {
    if (r.outcome && matchRule(m, r.def)) return r;
  }
  return null;
}

/** Human-readable one-liner for a rule (for the manager UI). */
export function describeRule(def: RuleDefinition): string {
  if (!def?.conditions?.length) return "no conditions";
  const join = def.match === "all" ? " AND " : " OR ";
  return def.conditions
    .map((c) => {
      const field = c.field === "header" ? `header ${c.headerName}` : c.field;
      if (c.op === "exists") return `${field} exists`;
      return `${field} ${c.op} "${c.value ?? ""}"`;
    })
    .join(join);
}
