import type { ModelProvider } from "./model";

export type ExtractionKind = "otp" | "receipt" | "shipping" | "bill";

export interface ExtractionField {
  key: string;
  label: string;
}

export interface ExtractionKindDef {
  kind: ExtractionKind;
  label: string;
  description: string;
  /** Classified categories whose messages are candidates for this extraction. */
  categories: string[];
  fields: ExtractionField[];
}

function schemaFor(fields: ExtractionField[]): Record<string, unknown> {
  const props: Record<string, unknown> = {
    found: { type: "boolean" },
  };
  const required = ["found"];
  for (const f of fields) {
    props[f.key] = { type: "string" };
    required.push(f.key);
  }
  return {
    type: "object",
    properties: props,
    required,
    additionalProperties: false,
  };
}

export const EXTRACTION_KINDS: Record<ExtractionKind, ExtractionKindDef> = {
  otp: {
    kind: "otp",
    label: "OTP & verification codes",
    description: "One-time passcodes / 2FA codes",
    categories: ["Updates", "Notifications", "Transactional"],
    fields: [
      { key: "code", label: "Code" },
      { key: "service", label: "Service" },
      { key: "expires", label: "Expires" },
    ],
  },
  receipt: {
    kind: "receipt",
    label: "Receipts & invoices",
    description: "Purchase totals, vendors, order ids",
    categories: ["Transactional"],
    fields: [
      { key: "vendor", label: "Vendor" },
      { key: "total", label: "Total" },
      { key: "currency", label: "Currency" },
      { key: "date", label: "Date" },
      { key: "orderId", label: "Order #" },
    ],
  },
  shipping: {
    kind: "shipping",
    label: "Shipments",
    description: "Carriers, tracking numbers, delivery ETAs",
    categories: ["Transactional", "Notifications"],
    fields: [
      { key: "carrier", label: "Carrier" },
      { key: "trackingNumber", label: "Tracking #" },
      { key: "status", label: "Status" },
      { key: "eta", label: "ETA" },
    ],
  },
  bill: {
    kind: "bill",
    label: "Bills due",
    description: "Billers, amounts due, due dates",
    categories: ["Transactional", "Updates"],
    fields: [
      { key: "biller", label: "Biller" },
      { key: "amountDue", label: "Amount due" },
      { key: "dueDate", label: "Due date" },
    ],
  },
};

export const EXTRACTION_LIST = Object.values(EXTRACTION_KINDS);

export interface ExtractInput {
  from: string;
  subject: string;
  snippet?: string;
  body?: string;
}

/** Extract one kind's fields from a message, or null if not present. */
export async function extractFromMessage(
  model: ModelProvider,
  msg: ExtractInput,
  def: ExtractionKindDef,
): Promise<Record<string, string> | null> {
  const system =
    `You extract ${def.label} from an email. Return ONLY the JSON object. ` +
    `If the email does not clearly contain ${def.label}, set "found" to false and leave the other fields as empty strings. ` +
    `Copy values verbatim; do not invent anything.`;
  const content = msg.body
    ? msg.body.replace(/\s+/g, " ").slice(0, 2500)
    : (msg.snippet ?? "");
  const user = `From: ${msg.from}\nSubject: ${msg.subject}\nBody: ${content}`;

  const raw = await model.generateStructured(system, user, schemaFor(def.fields), {
    maxTokens: 400,
  });
  const obj = raw as Record<string, unknown> | null;
  if (!obj || obj.found === false || obj.found === "false") return null;

  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const v = obj[f.key];
    if (v != null && String(v).trim()) out[f.key] = String(v).trim();
  }
  return Object.keys(out).length ? out : null;
}
