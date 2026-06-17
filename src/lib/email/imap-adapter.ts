import { ImapFlow, type FetchMessageObject } from "imapflow";
import nodemailer, { type Transporter } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { simpleParser } from "mailparser";
import {
  type EmailLabel,
  type EmailMessage,
  type EmailProvider,
  type ListOptions,
  type ListResult,
  type MessageId,
  type OutgoingMessage,
  type SearchOptions,
  IMAP_CAPABILITIES,
} from "./types";

export interface ImapSmtpConfig {
  user: string;
  pass: string; // Gmail App Password
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

const GMAIL_ALL = "[Gmail]/All Mail";
const GMAIL_TRASH = "[Gmail]/Trash";
const GMAIL_DRAFTS = "[Gmail]/Drafts";
const SYSTEM_INBOX = "\\Inbox"; // runtime string is "\Inbox"
const SEEN = "\\Seen";

/** Headers the classifier heuristics rely on (Stage A). */
const HEADER_KEYS = [
  "from",
  "to",
  "cc",
  "subject",
  "date",
  "message-id",
  "reply-to",
  "return-path",
  "list-unsubscribe",
  "list-unsubscribe-post",
  "list-id",
  "precedence",
  "auto-submitted",
  "x-priority",
  "x-mailer",
];

function makeId(
  mailbox: string,
  uidValidity: bigint | string | number,
  uid: number,
): MessageId {
  return `${mailbox}:${uidValidity}:${uid}`;
}

function parseId(id: MessageId): { mailbox: string; uid: number } {
  const parts = id.split(":");
  const uid = Number(parts.pop());
  parts.pop(); // uidValidity (not needed to address the message in-session)
  const mailbox = parts.join(":");
  return { mailbox, uid };
}

/** Parse a raw header block (Buffer) into a lower-cased key→value map (folding-aware). */
function parseHeaders(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let key = "";
  let val = "";
  const flush = () => {
    if (key) out[key] = out[key] ? `${out[key]}, ${val.trim()}` : val.trim();
  };
  for (const line of buf.toString("utf8").split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && key) {
      val += " " + line.trim();
      continue;
    }
    flush();
    const idx = line.indexOf(":");
    if (idx > 0) {
      key = line.slice(0, idx).trim().toLowerCase();
      val = line.slice(idx + 1).trim();
    } else {
      key = "";
      val = "";
    }
  }
  flush();
  return out;
}

function toIso(d: Date | string | undefined): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function mapFetch(
  msg: FetchMessageObject,
  mailbox: string,
  uidValidity: string,
): EmailMessage {
  const from = msg.envelope?.from?.[0];
  const headers = msg.headers ? parseHeaders(msg.headers) : undefined;
  return {
    id: makeId(mailbox, uidValidity, msg.uid),
    threadId: msg.threadId,
    labelIds: msg.labels ? Array.from(msg.labels) : [],
    from: from?.address ?? "",
    fromName: from?.name || undefined,
    to: (msg.envelope?.to ?? [])
      .map((a) => a.address ?? "")
      .filter((a): a is string => Boolean(a)),
    cc: (msg.envelope?.cc ?? [])
      .map((a) => a.address ?? "")
      .filter((a): a is string => Boolean(a)),
    subject: msg.envelope?.subject ?? headers?.subject ?? "",
    date: toIso(msg.envelope?.date ?? msg.internalDate),
    unread: !msg.flags?.has(SEEN),
    hasAttachments: false,
    sizeEstimate: msg.size,
    headers,
  };
}

export class ImapSmtpProvider implements EmailProvider {
  readonly capabilities = IMAP_CAPABILITIES;
  private client?: ImapFlow;
  private transporter?: Transporter;

  constructor(private readonly config: ImapSmtpConfig) {}

  private async getClient(): Promise<ImapFlow> {
    if (this.client?.usable) return this.client;
    const client = new ImapFlow({
      host: this.config.imapHost,
      port: this.config.imapPort,
      secure: this.config.imapPort === 993,
      auth: { user: this.config.user, pass: this.config.pass },
      logger: false,
      emitLogs: false,
    });
    await client.connect();
    this.client = client;
    return client;
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.smtpHost,
        port: this.config.smtpPort,
        secure: this.config.smtpPort === 465,
        auth: { user: this.config.user, pass: this.config.pass },
      });
    }
    return this.transporter;
  }

  async verify(): Promise<{ ok: boolean; emailAddress?: string; detail?: string }> {
    try {
      await this.getClient();
      return { ok: true, emailAddress: this.config.user };
    } catch (err) {
      return { ok: false, detail: (err as Error).message };
    }
  }

  private async fetchPage(
    mailbox: string,
    query: { all?: boolean; seen?: boolean },
    pageToken: string | undefined,
    maxResults: number,
  ): Promise<ListResult> {
    const client = await this.getClient();
    const lock = await client.getMailboxLock(mailbox);
    try {
      const uidValidity = String(client.mailbox ? client.mailbox.uidValidity : "0");
      const found = (await client.search(query, { uid: true })) || [];
      const sorted = [...found].sort((a, b) => b - a); // newest first
      const cursor = pageToken ? Number(pageToken) : undefined;
      const startIdx = cursor ? sorted.findIndex((u) => u < cursor) : 0;
      const page =
        startIdx < 0 ? [] : sorted.slice(startIdx, startIdx + maxResults);

      const messages: EmailMessage[] = [];
      if (page.length > 0) {
        for await (const msg of client.fetch(
          page,
          {
            uid: true,
            envelope: true,
            flags: true,
            size: true,
            internalDate: true,
            labels: true,
            threadId: true,
            headers: HEADER_KEYS,
          },
          { uid: true },
        )) {
          messages.push(mapFetch(msg, mailbox, uidValidity));
        }
      }

      const last = page[page.length - 1];
      const nextPageToken =
        page.length === maxResults && last !== undefined
          ? String(last)
          : undefined;
      return { messages, nextPageToken, estimatedTotal: sorted.length };
    } finally {
      lock.release();
    }
  }

  async listMessages(opts: ListOptions): Promise<ListResult> {
    return this.fetchPage(
      opts.labelId ?? "INBOX",
      { all: true },
      opts.pageToken,
      opts.maxResults ?? 100,
    );
  }

  async search(opts: SearchOptions): Promise<ListResult> {
    const q = opts.query.toLowerCase();
    const query = q.includes("is:unread") || q.includes("unread")
      ? { seen: false }
      : { all: true };
    return this.fetchPage(
      opts.labelId ?? "INBOX",
      query,
      opts.pageToken,
      opts.maxResults ?? 100,
    );
  }

  async getMessage(
    id: MessageId,
    opts?: { format?: "full" | "metadata" | "raw" },
  ): Promise<EmailMessage> {
    const { mailbox, uid } = parseId(id);
    const wantSource = opts?.format === "full" || opts?.format === "raw";
    const client = await this.getClient();
    const lock = await client.getMailboxLock(mailbox);
    try {
      const uidValidity = String(client.mailbox ? client.mailbox.uidValidity : "0");
      const msg = await client.fetchOne(
        String(uid),
        {
          uid: true,
          envelope: true,
          flags: true,
          size: true,
          internalDate: true,
          labels: true,
          threadId: true,
          headers: HEADER_KEYS,
          source: wantSource,
        },
        { uid: true },
      );
      if (!msg) throw new Error(`Message ${id} not found`);
      const base = mapFetch(msg, mailbox, uidValidity);
      if (wantSource && msg.source) {
        const parsed = await simpleParser(msg.source);
        base.text = parsed.text ?? undefined;
        base.html = typeof parsed.html === "string" ? parsed.html : undefined;
        base.snippet =
          (parsed.text ?? "").replace(/\s+/g, " ").trim().slice(0, 400) ||
          undefined;
        base.hasAttachments = (parsed.attachments?.length ?? 0) > 0;
        if (opts?.format === "raw") base.raw = msg.source;
      }
      return base;
    } finally {
      lock.release();
    }
  }

  async listLabels(): Promise<EmailLabel[]> {
    const client = await this.getClient();
    const list = await client.list();
    return list.map((mb) => {
      const isSystem = mb.path.startsWith("[Gmail]") || Boolean(mb.specialUse);
      const segs = mb.path.split(mb.delimiter || "/");
      return {
        id: mb.path,
        name: segs[segs.length - 1] || mb.path,
        type: isSystem ? "system" : "user",
        parentPath: segs.length > 1 ? segs.slice(0, -1).join("/") : undefined,
      } satisfies EmailLabel;
    });
  }

  async ensureLabel(name: string): Promise<string> {
    const client = await this.getClient();
    try {
      await client.mailboxCreate(name);
    } catch {
      // already exists — fine
    }
    return name;
  }

  private async storeLabels(
    id: MessageId,
    labels: string[],
    add: boolean,
  ): Promise<void> {
    const { mailbox, uid } = parseId(id);
    const client = await this.getClient();
    const lock = await client.getMailboxLock(mailbox);
    try {
      if (add) {
        await client.messageFlagsAdd(String(uid), labels, {
          uid: true,
          useLabels: true,
        });
      } else {
        await client.messageFlagsRemove(String(uid), labels, {
          uid: true,
          useLabels: true,
        });
      }
    } finally {
      lock.release();
    }
  }

  async applyLabel(id: MessageId, labelId: string): Promise<void> {
    await this.ensureLabel(labelId);
    await this.storeLabels(id, [labelId], true);
  }

  async removeLabel(id: MessageId, labelId: string): Promise<void> {
    await this.storeLabels(id, [labelId], false);
  }

  /** Archive = remove the \Inbox label (message stays in All Mail). */
  async archive(id: MessageId): Promise<void> {
    await this.storeLabels(id, [SYSTEM_INBOX], false);
  }

  async markRead(id: MessageId, read: boolean): Promise<void> {
    const { mailbox, uid } = parseId(id);
    const client = await this.getClient();
    const lock = await client.getMailboxLock(mailbox);
    try {
      if (read) {
        await client.messageFlagsAdd(String(uid), [SEEN], { uid: true });
      } else {
        await client.messageFlagsRemove(String(uid), [SEEN], { uid: true });
      }
    } finally {
      lock.release();
    }
  }

  /** Trash = move to [Gmail]/Trash (reversible). NEVER expunge/permanent-delete. */
  async trash(id: MessageId): Promise<void> {
    const { mailbox, uid } = parseId(id);
    const client = await this.getClient();
    const lock = await client.getMailboxLock(mailbox);
    try {
      await client.messageMove(String(uid), GMAIL_TRASH, { uid: true });
    } finally {
      lock.release();
    }
  }

  async sendMessage(
    msg: OutgoingMessage,
  ): Promise<{ id: MessageId; threadId?: string }> {
    const info = await this.getTransporter().sendMail({
      from: this.config.user,
      to: msg.to,
      cc: msg.cc,
      bcc: msg.bcc,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      inReplyTo: msg.inReplyTo,
      attachments: msg.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });
    return { id: info.messageId, threadId: msg.threadId };
  }

  async createDraft(msg: OutgoingMessage): Promise<{ id: MessageId }> {
    const raw = await new MailComposer({
      from: this.config.user,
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
    const client = await this.getClient();
    const res = await client.append(GMAIL_DRAFTS, raw, ["\\Draft"]);
    const id =
      res && res.uid !== undefined
        ? makeId(GMAIL_DRAFTS, res.uidValidity ?? "0", res.uid)
        : "draft";
    return { id };
  }

  async close(): Promise<void> {
    if (this.client?.usable) {
      try {
        await this.client.logout();
      } catch {
        // ignore
      }
    }
    this.client = undefined;
    this.transporter?.close();
    this.transporter = undefined;
  }
}

export function createImapSmtpProvider(config: ImapSmtpConfig): ImapSmtpProvider {
  return new ImapSmtpProvider(config);
}
