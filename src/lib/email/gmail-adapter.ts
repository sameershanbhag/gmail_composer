import { google, type gmail_v1 } from "googleapis";
import MailComposer from "nodemailer/lib/mail-composer";
import {
  type EmailLabel,
  type EmailMessage,
  type EmailProvider,
  type ListOptions,
  type ListResult,
  type MessageId,
  type OutgoingMessage,
  type SearchOptions,
  GMAIL_API_CAPABILITIES,
} from "./types";
import type { GoogleClient } from "./google-oauth";

const METADATA_HEADERS = [
  "From",
  "To",
  "Cc",
  "Subject",
  "Date",
  "Message-Id",
  "Reply-To",
  "Return-Path",
  "List-Unsubscribe",
  "List-Unsubscribe-Post",
  "List-Id",
  "Precedence",
  "Auto-Submitted",
];

function parseAddress(v?: string): { address: string; name?: string } {
  if (!v) return { address: "" };
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { address: m[2].trim(), name: m[1].trim() || undefined };
  return { address: v.trim() };
}

function headerMap(
  headers?: gmail_v1.Schema$MessagePartHeader[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headers ?? []) {
    if (h.name) out[h.name.toLowerCase()] = h.value ?? "";
  }
  return out;
}

function mapMessage(m: gmail_v1.Schema$Message): EmailMessage {
  const h = headerMap(m.payload?.headers);
  const from = parseAddress(h["from"]);
  const labelIds = m.labelIds ?? [];
  return {
    id: m.id ?? "",
    threadId: m.threadId ?? undefined,
    labelIds,
    from: from.address,
    fromName: from.name,
    to: (h["to"] ?? "")
      .split(",")
      .map((s) => parseAddress(s).address)
      .filter(Boolean),
    subject: h["subject"] ?? "",
    date: m.internalDate
      ? new Date(Number(m.internalDate)).toISOString()
      : (h["date"] ?? ""),
    snippet: m.snippet ?? undefined,
    unread: labelIds.includes("UNREAD"),
    hasAttachments: Boolean(
      m.payload?.parts?.some((p) => p.filename && p.filename.length > 0),
    ),
    sizeEstimate: m.sizeEstimate ?? undefined,
    headers: h,
  };
}

export class GmailApiProvider implements EmailProvider {
  readonly capabilities = GMAIL_API_CAPABILITIES;
  private gmail: gmail_v1.Gmail;
  private labelCache?: Map<string, string>; // name → id

  constructor(client: GoogleClient) {
    this.gmail = google.gmail({ version: "v1", auth: client });
  }

  async verify() {
    try {
      const { data } = await this.gmail.users.getProfile({ userId: "me" });
      return { ok: true, emailAddress: data.emailAddress ?? undefined };
    } catch (err) {
      return { ok: false, detail: (err as Error).message };
    }
  }

  private async getMany(ids: string[]): Promise<EmailMessage[]> {
    const out: EmailMessage[] = [];
    let i = 0;
    const workers = Array.from(
      { length: Math.min(8, ids.length) },
      async () => {
        while (true) {
          const idx = i++;
          if (idx >= ids.length) break;
          try {
            out.push(await this.getMessage(ids[idx], { format: "metadata" }));
          } catch {
            /* skip individual failures */
          }
        }
      },
    );
    await Promise.all(workers);
    return out;
  }

  private async listByQuery(
    q: string | undefined,
    labelId: string | undefined,
    maxResults: number,
    pageToken?: string,
  ): Promise<ListResult> {
    const res = await this.gmail.users.messages.list({
      userId: "me",
      q,
      labelIds: labelId ? [labelId] : undefined,
      maxResults,
      pageToken,
    });
    const ids = (res.data.messages ?? [])
      .map((m) => m.id)
      .filter((id): id is string => Boolean(id));
    const messages = await this.getMany(ids);
    return {
      messages,
      nextPageToken: res.data.nextPageToken ?? undefined,
      estimatedTotal: res.data.resultSizeEstimate ?? undefined,
    };
  }

  async listMessages(opts: ListOptions): Promise<ListResult> {
    return this.listByQuery(
      undefined,
      opts.labelId ?? "INBOX",
      opts.maxResults ?? 100,
      opts.pageToken,
    );
  }

  async search(opts: SearchOptions): Promise<ListResult> {
    return this.listByQuery(
      opts.query,
      opts.labelId,
      opts.maxResults ?? 100,
      opts.pageToken,
    );
  }

  async getMessage(
    id: MessageId,
    opts?: { format?: "full" | "metadata" | "raw" },
  ): Promise<EmailMessage> {
    const format =
      opts?.format === "raw"
        ? "raw"
        : opts?.format === "full"
          ? "full"
          : "metadata";
    const res = await this.gmail.users.messages.get({
      userId: "me",
      id,
      format,
      metadataHeaders: format === "metadata" ? METADATA_HEADERS : undefined,
    });
    const msg = mapMessage(res.data);
    if (format === "raw" && res.data.raw) {
      msg.raw = Buffer.from(res.data.raw, "base64url");
    }
    return msg;
  }

  private async labelMap(): Promise<Map<string, string>> {
    if (this.labelCache) return this.labelCache;
    const res = await this.gmail.users.labels.list({ userId: "me" });
    const map = new Map<string, string>();
    for (const l of res.data.labels ?? []) {
      if (l.name && l.id) map.set(l.name, l.id);
    }
    this.labelCache = map;
    return map;
  }

  async listLabels(): Promise<EmailLabel[]> {
    const res = await this.gmail.users.labels.list({ userId: "me" });
    return (res.data.labels ?? []).map((l) => ({
      id: l.id ?? "",
      name: l.name ?? "",
      type: l.type === "system" ? "system" : "user",
      parentPath: l.name?.includes("/")
        ? l.name.split("/").slice(0, -1).join("/")
        : undefined,
    }));
  }

  async ensureLabel(name: string): Promise<string> {
    const map = await this.labelMap();
    const existing = map.get(name);
    if (existing) return existing;
    const res = await this.gmail.users.labels.create({
      userId: "me",
      requestBody: {
        name,
        labelListVisibility: "labelShow",
        messageListVisibility: "show",
      },
    });
    const id = res.data.id ?? name;
    this.labelCache?.set(name, id);
    return id;
  }

  private async resolveLabelId(nameOrId: string): Promise<string | undefined> {
    // System labels (INBOX, UNREAD, …) are their own ids.
    if (/^[A-Z_]+$/.test(nameOrId) || nameOrId.startsWith("Label_")) {
      return nameOrId;
    }
    return (await this.labelMap()).get(nameOrId);
  }

  private async modify(
    id: MessageId,
    add: string[],
    remove: string[],
  ): Promise<void> {
    await this.gmail.users.messages.modify({
      userId: "me",
      id,
      requestBody: { addLabelIds: add, removeLabelIds: remove },
    });
  }

  async applyLabel(id: MessageId, labelId: string): Promise<void> {
    const realId = await this.ensureLabel(labelId);
    await this.modify(id, [realId], []);
  }

  async removeLabel(id: MessageId, labelId: string): Promise<void> {
    const realId = await this.resolveLabelId(labelId);
    if (realId) await this.modify(id, [], [realId]);
  }

  async archive(id: MessageId): Promise<void> {
    await this.modify(id, [], ["INBOX"]);
  }

  async markRead(id: MessageId, read: boolean): Promise<void> {
    await this.modify(id, read ? [] : ["UNREAD"], read ? ["UNREAD"] : []);
  }

  async trash(id: MessageId): Promise<void> {
    await this.gmail.users.messages.trash({ userId: "me", id });
  }

  private async buildRaw(msg: OutgoingMessage): Promise<string> {
    const mime = await new MailComposer({
      to: msg.to,
      cc: msg.cc,
      bcc: msg.bcc,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      inReplyTo: msg.inReplyTo,
      attachments: msg.attachments,
    })
      .compile()
      .build();
    return mime.toString("base64url");
  }

  async sendMessage(msg: OutgoingMessage) {
    const raw = await this.buildRaw(msg);
    const res = await this.gmail.users.messages.send({
      userId: "me",
      requestBody: { raw, threadId: msg.threadId },
    });
    return { id: res.data.id ?? "", threadId: res.data.threadId ?? undefined };
  }

  async createDraft(msg: OutgoingMessage) {
    const raw = await this.buildRaw(msg);
    const res = await this.gmail.users.drafts.create({
      userId: "me",
      requestBody: { message: { raw, threadId: msg.threadId } },
    });
    return { id: res.data.id ?? "" };
  }

  async close(): Promise<void> {
    // REST client — nothing to release.
  }

  // Capability-gated extras (present only on the Gmail API path).
  async batchModify(
    ids: MessageId[],
    add: string[],
    remove: string[],
  ): Promise<void> {
    const addIds = (
      await Promise.all(add.map((a) => this.ensureLabel(a)))
    ).filter(Boolean);
    const removeIds = (
      await Promise.all(remove.map((r) => this.resolveLabelId(r)))
    ).filter((x): x is string => Boolean(x));
    for (let i = 0; i < ids.length; i += 1000) {
      await this.gmail.users.messages.batchModify({
        userId: "me",
        requestBody: {
          ids: ids.slice(i, i + 1000),
          addLabelIds: addIds,
          removeLabelIds: removeIds,
        },
      });
    }
  }

  async createFilter(
    criteria: Record<string, unknown>,
    actions: Record<string, unknown>,
  ): Promise<{ id: string }> {
    const res = await this.gmail.users.settings.filters.create({
      userId: "me",
      requestBody: {
        criteria: criteria as gmail_v1.Schema$FilterCriteria,
        action: actions as gmail_v1.Schema$FilterAction,
      },
    });
    return { id: res.data.id ?? "" };
  }
}
