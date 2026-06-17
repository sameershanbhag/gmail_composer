"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  Bell,
  Briefcase,
  Check,
  Inbox,
  Loader2,
  type LucideIcon,
  Newspaper,
  PenLine,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Star,
  Tag,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  ComposeDialog,
  type ComposeTarget,
} from "@/components/compose/compose-dialog";

export interface SummaryRow {
  categoryId: string | null;
  category: string;
  action: string;
  pending: number;
  approved: number;
  applied: number;
  rejected: number;
  important: number;
  total: number;
}
interface ListRow {
  id: string;
  messageId: string;
  from: string | null;
  fromName: string | null;
  subject: string | null;
  category: string | null;
  confidence: number | null;
  important: boolean | null;
  status: string;
  reasoning: string | null;
}
interface Run {
  id: string;
  status: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  errorText?: string | null;
}

const CAT_META: Record<string, { icon: LucideIcon; color: string }> = {
  Marketing: { icon: Tag, color: "text-orange-500 bg-orange-500/10 dark:bg-orange-500/20" },
  Newsletter: { icon: Newspaper, color: "text-blue-500 bg-blue-500/10 dark:bg-blue-500/20" },
  Notifications: { icon: Bell, color: "text-violet-500 bg-violet-500/10 dark:bg-violet-500/20" },
  Social: { icon: Users, color: "text-sky-500 bg-sky-500/10 dark:bg-sky-500/20" },
  Transactional: { icon: Receipt, color: "text-emerald-500 bg-emerald-500/10 dark:bg-emerald-500/20" },
  Updates: { icon: RefreshCw, color: "text-amber-500 bg-amber-500/10 dark:bg-amber-500/20" },
  Personal: { icon: User, color: "text-pink-500 bg-pink-500/10 dark:bg-pink-500/20" },
  Work: { icon: Briefcase, color: "text-indigo-500 bg-indigo-500/10 dark:bg-indigo-500/20" },
  Spam: { icon: ShieldAlert, color: "text-red-500 bg-red-500/10 dark:bg-red-500/20" },
  Other: { icon: Inbox, color: "text-muted-foreground bg-muted dark:text-foreground/70" },
};
const meta = (c: string) => CAT_META[c] ?? CAT_META.Other;

const ACTION_LABEL: Record<string, string> = {
  archive: "Archive",
  trash: "Trash",
  label: "Keep in inbox",
};
const ACTION_ICON: Record<string, LucideIcon> = {
  archive: Archive,
  trash: Trash2,
  label: Inbox,
};
const DONE = ["completed", "failed", "cancelled"];

export function ReviewBoard({ initialSummary }: { initialSummary: SummaryRow[] }) {
  const [summary, setSummary] = useState(initialSummary);
  const [important, setImportant] = useState<ListRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [applyRun, setApplyRun] = useState<Run | null>(null);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [rows, setRows] = useState<ListRow[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [composeTarget, setComposeTarget] = useState<ComposeTarget | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const totalPending = summary.reduce((a, s) => a + s.pending, 0);
  const totalApproved = summary.reduce((a, s) => a + s.approved, 0);
  const totalImportant = summary.reduce((a, s) => a + s.important, 0);

  const refresh = useCallback(async () => {
    const s = await fetch("/api/suggestions").then((r) => r.json());
    setSummary(s.summary as SummaryRow[]);
  }, []);

  const loadImportant = useCallback(async () => {
    const d = await fetch(
      "/api/suggestions/list?important=1&limit=20",
    ).then((r) => r.json());
    setImportant((d.rows as ListRow[]).filter((r) => r.status === "pending"));
  }, []);

  useEffect(() => {
    void loadImportant();
  }, [loadImportant]);

  useEffect(
    () => () => void (timer.current && clearInterval(timer.current)),
    [],
  );

  async function setStatus(ids: string[], toStatus: "approved" | "rejected") {
    await fetch("/api/suggestions/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, toStatus }),
    });
  }

  async function bulkCategory(
    category: string,
    toStatus: "approved" | "rejected",
  ) {
    setBusy(true);
    try {
      await fetch("/api/suggestions/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, fromStatus: "pending", toStatus }),
      });
      await Promise.all([refresh(), loadImportant()]);
    } finally {
      setBusy(false);
    }
  }

  async function approveAll() {
    setBusy(true);
    try {
      for (const s of summary.filter((x) => x.pending > 0)) {
        await fetch("/api/suggestions/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: s.category,
            fromStatus: "pending",
            toStatus: "approved",
          }),
        });
      }
      await Promise.all([refresh(), loadImportant()]);
      toast.success("Approved all pending");
    } finally {
      setBusy(false);
    }
  }

  function pollApply(runId: string) {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      const r: Run = await fetch(`/api/runs/${runId}`).then((x) => x.json());
      setApplyRun(r);
      if (DONE.includes(r.status)) {
        if (timer.current) clearInterval(timer.current);
        await refresh();
        if (r.status === "completed")
          toast.success(
            `Applied ${r.succeeded} to Gmail${
              r.failed ? ` · ${r.failed} failed` : ""
            }`,
          );
        else toast.error(r.errorText || "Apply failed");
      }
    }, 1500);
  }

  async function applyApproved() {
    const res = await fetch("/api/suggestions/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) return toast.error(data.error || "Could not apply");
    setApplyRun({
      id: data.runId,
      status: "running",
      total: totalApproved,
      processed: 0,
      succeeded: 0,
      failed: 0,
    });
    pollApply(data.runId);
  }

  async function openCategory(category: string) {
    setOpenCat(category);
    setRows([]);
    setLoadingRows(true);
    try {
      const d = await fetch(
        `/api/suggestions/list?category=${encodeURIComponent(category)}&limit=100`,
      ).then((r) => r.json());
      setRows(d.rows as ListRow[]);
    } finally {
      setLoadingRows(false);
    }
  }

  async function rowAction(
    id: string,
    toStatus: "approved" | "rejected",
    where: "dialog" | "important",
  ) {
    if (pendingId) return;
    setPendingId(id);
    try {
      await setStatus([id], toStatus);
      if (where === "dialog")
        setRows((rs) =>
          rs.map((r) => (r.id === id ? { ...r, status: toStatus } : r)),
        );
      else setImportant((rs) => rs.filter((r) => r.id !== id));
      void refresh();
    } finally {
      setPendingId(null);
    }
  }

  const applying = applyRun && !DONE.includes(applyRun.status);

  if (summary.length === 0) {
    return (
      <div className="rounded-xl border bg-card py-16 text-center text-muted-foreground">
        <span className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
          <Inbox aria-hidden="true" className="h-5 w-5" />
        </span>
        Nothing to review yet. Run a scan from the{" "}
        <Link
          href="/"
          className="text-primary underline underline-offset-2 transition-colors hover:text-primary/80"
        >
          Scan
        </Link>{" "}
        page first.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Pending" value={totalPending} />
        <Stat
          label="Approved"
          value={totalApproved}
          accent="text-emerald-600 dark:text-emerald-400"
        />
        <Stat
          label="Important"
          value={totalImportant}
          accent="text-amber-600 dark:text-amber-400"
        />
        <Stat label="Categories" value={summary.length} />
      </div>

      {/* Apply bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          {totalApproved > 0 ? (
            <>
              <span className="font-medium text-foreground">
                {totalApproved.toLocaleString()}
              </span>{" "}
              approved and ready to apply to Gmail
            </>
          ) : (
            "Approve suggestions below, then apply them to Gmail."
          )}
        </p>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 sm:flex-none"
            disabled={busy || totalPending === 0}
            onClick={approveAll}
          >
            {busy ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Check aria-hidden="true" className="mr-1.5 h-4 w-4" />
            )}
            {busy ? "Approving…" : "Approve all"}
          </Button>
          <Button
            size="sm"
            className="flex-1 sm:flex-none"
            disabled={Boolean(applying) || totalApproved === 0}
            onClick={applyApproved}
          >
            {applying
              ? "Applying…"
              : `Apply ${totalApproved.toLocaleString()} to Gmail`}
          </Button>
        </div>
      </div>

      {applyRun && (applying || applyRun.status === "failed") && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-xl border bg-muted/30 p-4"
        >
          <div className="flex justify-between text-sm">
            <span
              className={cn(
                "capitalize",
                applyRun.status === "failed" && "text-destructive",
              )}
            >
              Applying — {applyRun.status}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {applyRun.processed}/{applyRun.total} · {applyRun.succeeded} ok
              {applyRun.failed ? ` · ${applyRun.failed} failed` : ""}
            </span>
          </div>
          <Progress
            value={
              applyRun.total
                ? Math.round((applyRun.processed / applyRun.total) * 100)
                : 0
            }
          />
          {applyRun.errorText && (
            <p className="text-xs text-destructive">{applyRun.errorText}</p>
          )}
        </div>
      )}

      {/* Needs attention */}
      {important.length > 0 && (
        <div className="rounded-xl border bg-card">
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <Star aria-hidden="true" className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-medium">Needs your attention</h2>
            <Badge variant="secondary" className="ml-auto">
              {important.length}
            </Badge>
          </div>
          <div className="divide-y">
            {important.map((r) => (
              <RowItem
                key={r.id}
                row={r}
                pending={pendingId === r.id}
                onApprove={() => rowAction(r.id, "approved", "important")}
                onReject={() => rowAction(r.id, "rejected", "important")}
                onCompose={() =>
                  setComposeTarget({
                    messageId: r.messageId,
                    subject: r.subject,
                    from: r.from,
                  })
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Category grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {summary.map((s) => {
          const m = meta(s.category);
          const Icon = m.icon;
          const ActionIcon = ACTION_ICON[s.action] ?? Inbox;
          const reviewed = s.approved + s.applied;
          return (
            <div
              key={s.category}
              className="group flex flex-col rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20"
            >
              <div className="mb-3 flex items-center gap-3">
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg",
                    m.color,
                  )}
                >
                  <Icon aria-hidden="true" className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium">{s.category}</div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <ActionIcon aria-hidden="true" className="h-3 w-3" />
                    {ACTION_LABEL[s.action] ?? s.action}
                  </div>
                </div>
                <span className="ml-auto font-display text-xl font-semibold tabular-nums">
                  {s.total.toLocaleString()}
                </span>
              </div>

              <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {s.pending > 0 && <span>{s.pending} pending</span>}
                {s.approved > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {s.approved} approved
                  </span>
                )}
                {s.applied > 0 && <span>{s.applied} applied</span>}
                {s.important > 0 && (
                  <span className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                    <Star aria-hidden="true" className="h-3 w-3" /> {s.important}
                  </span>
                )}
              </div>
              {s.total > 0 && (
                <Progress
                  value={Math.round((reviewed / s.total) * 100)}
                  className="mb-3 h-1.5"
                />
              )}

              <div className="mt-auto flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  disabled={busy || s.pending === 0}
                  onClick={() => bulkCategory(s.category, "approved")}
                >
                  Approve {s.pending || ""}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || s.pending === 0}
                  onClick={() => bulkCategory(s.category, "rejected")}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openCategory(s.category)}
                >
                  View
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={Boolean(openCat)} onOpenChange={(o) => !o && setOpenCat(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {openCat}
              <span className="text-sm font-normal text-muted-foreground">
                · {rows.length} shown
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="-mx-1 max-h-[65vh] overflow-y-auto px-1">
            <div className="divide-y">
              {loadingRows &&
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3">
                    <div className="h-9 flex-1 animate-pulse rounded-md bg-muted" />
                  </div>
                ))}
              {!loadingRows && rows.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No emails in this category.
                </p>
              )}
              {rows.map((r) => (
                <RowItem
                  key={r.id}
                  row={r}
                  pending={pendingId === r.id}
                  onApprove={() => rowAction(r.id, "approved", "dialog")}
                  onReject={() => rowAction(r.id, "rejected", "dialog")}
                  onCompose={() =>
                    setComposeTarget({
                      messageId: r.messageId,
                      subject: r.subject,
                      from: r.from,
                    })
                  }
                />
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ComposeDialog
        target={composeTarget}
        onClose={() => setComposeTarget(null)}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div
        className={cn(
          "font-display text-2xl font-semibold tabular-nums",
          accent,
        )}
      >
        {value.toLocaleString()}
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function RowItem({
  row,
  pending,
  onApprove,
  onReject,
  onCompose,
}: {
  row: ListRow;
  pending?: boolean;
  onApprove: () => void;
  onReject: () => void;
  onCompose?: () => void;
}) {
  const approved = row.status === "approved";
  const rejected = row.status === "rejected";
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {row.important && (
            <Star
              role="img"
              aria-label="Important"
              className="h-3 w-3 shrink-0 text-amber-500"
            />
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {row.subject || "(no subject)"}
          </span>
          <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-xs">
            {Math.round((row.confidence ?? 0) * 100)}%
          </Badge>
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {row.fromName ? `${row.fromName} · ` : ""}
          {row.from}
        </div>
        {row.reasoning && (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {row.reasoning}
          </div>
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        {onCompose && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 sm:h-7 sm:w-7"
            onClick={onCompose}
            aria-label="Draft reply"
          >
            <PenLine aria-hidden="true" className="h-3.5 w-3.5" />
          </Button>
        )}
        <Button
          size="icon"
          variant={approved ? "default" : "outline"}
          className="h-8 w-8 sm:h-7 sm:w-7"
          onClick={onApprove}
          disabled={pending}
          aria-pressed={approved}
          aria-label={approved ? "Approved" : "Approve"}
        >
          <Check aria-hidden="true" className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="icon"
          variant={rejected ? "destructive" : "ghost"}
          className="h-8 w-8 sm:h-7 sm:w-7"
          onClick={onReject}
          disabled={pending}
          aria-pressed={rejected}
          aria-label={rejected ? "Rejected" : "Reject"}
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
