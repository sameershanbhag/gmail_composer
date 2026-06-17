/**
 * The EmailProvider abstraction. Two adapters implement it:
 *  - imap-smtp  (Gmail App Password, low-friction, default)   — src/lib/email/imap-adapter.ts
 *  - gmail-api  (OAuth2, full features)                        — src/lib/email/gmail-adapter.ts
 *
 * The `capabilities` descriptor is the single source of truth for BOTH runtime
 * feature-gating and the onboarding UI copy. UIs must check capabilities before
 * invoking gated methods.
 */

export type MessageId = string; // Gmail message id | IMAP `${mailbox}:${uidValidity}:${uid}`
export type LabelId = string; // Gmail labelId | IMAP folder path / X-GM-LABELS token
export type ThreadId = string;
export type ProviderKind = "gmail-api" | "imap-smtp";

export interface ProviderCapabilities {
  kind: ProviderKind;
  realtimePush: boolean; // A:true (Pub/Sub)        B:false
  idleNearRealtime: boolean; // A:false                 B:true (single-folder IDLE)
  historyIncrementalSync: boolean; // A:true (historyId)      B:false (CONDSTORE polling)
  batchModify: boolean; // A:true (<=1000)         B:false (UID sets only)
  serverSideFilters: boolean; // A:true                  B:false
  drafts: "full" | "append-only"; // A:'full'                B:'append-only'
  labelColors: boolean; // A:true                  B:false
  nestedLabels: "metadata" | "path-only";
  permanentDelete: boolean; // never invoked by automation regardless
  searchSyntax: "gmail" | "gmail-raw-imap";
  maxBatchModifyIds: number; // A:1000  B:1
}

export interface EmailMessage {
  id: MessageId;
  threadId?: ThreadId;
  labelIds: LabelId[];
  from: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  subject: string;
  date: string;
  snippet?: string;
  unread: boolean;
  hasAttachments: boolean;
  sizeEstimate?: number;
  /** Selected headers used by the classifier heuristics (lower-cased keys). */
  headers?: Record<string, string>;
  raw?: Buffer;
  html?: string;
  text?: string;
}

export interface EmailLabel {
  id: LabelId;
  name: string;
  type: "system" | "user";
  parentPath?: string; // path-only on IMAP
  color?: { background: string; text: string }; // undefined on IMAP
  unreadCount?: number; // undefined on IMAP
  totalCount?: number; // undefined on IMAP
}

export interface ListOptions {
  labelId?: LabelId;
  pageToken?: string;
  maxResults?: number;
  /** Only fetch metadata (headers + snippet), never bodies — default for triage. */
  metadataOnly?: boolean;
}
export interface SearchOptions {
  query: string;
  labelId?: LabelId;
  pageToken?: string;
  maxResults?: number;
}
export interface ListResult {
  messages: EmailMessage[];
  nextPageToken?: string;
  /** Best-effort total for progress bars (may be approximate on IMAP). */
  estimatedTotal?: number;
}

export interface OutgoingMessage {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  threadId?: ThreadId;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
}

export interface EmailProvider {
  readonly capabilities: ProviderCapabilities;

  /** Verify the connection works (auth + reachability). */
  verify(): Promise<{ ok: boolean; emailAddress?: string; detail?: string }>;

  listMessages(opts: ListOptions): Promise<ListResult>;
  getMessage(
    id: MessageId,
    opts?: { format?: "full" | "metadata" | "raw" },
  ): Promise<EmailMessage>;
  search(opts: SearchOptions): Promise<ListResult>;

  listLabels(): Promise<EmailLabel[]>;
  ensureLabel(name: string): Promise<LabelId>;
  applyLabel(id: MessageId, labelId: LabelId): Promise<void>;
  removeLabel(id: MessageId, labelId: LabelId): Promise<void>;

  archive(id: MessageId): Promise<void>; // remove from INBOX
  markRead(id: MessageId, read: boolean): Promise<void>;
  trash(id: MessageId): Promise<void>; // reversible; NEVER permanent-delete

  sendMessage(
    msg: OutgoingMessage,
  ): Promise<{ id: MessageId; threadId?: ThreadId }>;
  createDraft(msg: OutgoingMessage): Promise<{ id: MessageId }>;

  /** Release any held connections. */
  close(): Promise<void>;

  // Capability-gated — present only on the Gmail API adapter.
  watch?(handler: (changeCursor: string) => void): Promise<{
    stop(): Promise<void>;
  }>;
  historySince?(
    startHistoryId: string,
  ): Promise<{ changes: EmailMessage[]; historyId: string }>;
  batchModify?(
    ids: MessageId[],
    add: LabelId[],
    remove: LabelId[],
  ): Promise<void>;
  createFilter?(
    criteria: Record<string, unknown>,
    actions: Record<string, unknown>,
  ): Promise<{ id: string }>;
}

export class UnsupportedOperationError extends Error {
  constructor(
    public op: string,
    public kind: ProviderKind,
  ) {
    super(`Operation "${op}" is not supported by the ${kind} connection.`);
    this.name = "UnsupportedOperationError";
  }
}

export const IMAP_CAPABILITIES: ProviderCapabilities = {
  kind: "imap-smtp",
  realtimePush: false,
  idleNearRealtime: true,
  historyIncrementalSync: false,
  batchModify: false,
  serverSideFilters: false,
  drafts: "append-only",
  labelColors: false,
  nestedLabels: "path-only",
  permanentDelete: false,
  searchSyntax: "gmail-raw-imap",
  maxBatchModifyIds: 1,
};

export const GMAIL_API_CAPABILITIES: ProviderCapabilities = {
  kind: "gmail-api",
  realtimePush: true,
  idleNearRealtime: false,
  historyIncrementalSync: true,
  batchModify: true,
  serverSideFilters: true,
  drafts: "full",
  labelColors: true,
  nestedLabels: "metadata",
  permanentDelete: false,
  searchSyntax: "gmail",
  maxBatchModifyIds: 1000,
};
