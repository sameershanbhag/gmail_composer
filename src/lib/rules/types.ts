/** Deterministic rule model (runs before heuristics + the LLM). User-editable —
 * this is the customization surface. AI/semantic matchers come in M4. */

export type ConditionField =
  | "from"
  | "fromDomain"
  | "subject"
  | "to"
  | "header"
  | "anyHeader";

export type ConditionOp =
  | "contains"
  | "equals"
  | "startsWith"
  | "endsWith"
  | "regex"
  | "exists";

export interface Condition {
  field: ConditionField;
  op: ConditionOp;
  value?: string;
  /** for field === "header" */
  headerName?: string;
  caseSensitive?: boolean;
}

export interface RuleDefinition {
  match: "all" | "any";
  conditions: Condition[];
}

export type RuleActionType = "label" | "archive" | "trash";

export interface RuleOutcome {
  category: string; // category name → Triage/<category> label
  action: RuleActionType;
  important?: boolean;
}

export const CONDITION_FIELDS: { value: ConditionField; label: string }[] = [
  { value: "fromDomain", label: "Sender domain" },
  { value: "from", label: "Sender address" },
  { value: "subject", label: "Subject" },
  { value: "to", label: "Recipient" },
  { value: "header", label: "Header" },
  { value: "anyHeader", label: "Any header" },
];

export const CONDITION_OPS: { value: ConditionOp; label: string }[] = [
  { value: "contains", label: "contains" },
  { value: "equals", label: "equals" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith", label: "ends with" },
  { value: "regex", label: "matches regex" },
  { value: "exists", label: "exists" },
];
