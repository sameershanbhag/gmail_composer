"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

interface Status {
  connection?: string | null;
  connectionConfigured: boolean;
  model: { id: string; ok: boolean; detail?: string };
}
interface Run {
  id: string;
  status: string;
  type: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  progress: number;
  errorText?: string | null;
}

const PRESETS = [
  { label: "200", value: 200 },
  { label: "1,000", value: 1000 },
  { label: "5,000", value: 5000 },
  { label: "All unread", value: 20000 },
];

const DONE = ["completed", "failed", "cancelled"];

export function ScanPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [limit, setLimit] = useState(1000);
  const [run, setRun] = useState<Run | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});
  }, []);

  const poll = useCallback((runId: string) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      try {
        const r: Run = await fetch(`/api/runs/${runId}`).then((x) => x.json());
        setRun(r);
        if (DONE.includes(r.status)) {
          if (timer.current) clearInterval(timer.current);
          if (r.status === "completed")
            toast.success(`Classified ${r.succeeded || r.processed} emails`);
          else if (r.status === "failed")
            toast.error(r.errorText || "Scan failed");
        }
      } catch {
        /* keep polling */
      }
    }, 1500);
  }, []);

  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  async function start() {
    setRun({
      id: "",
      status: "starting",
      type: "classify",
      total: 0,
      processed: 0,
      succeeded: 0,
      failed: 0,
      progress: 0,
    });
    const res = await fetch("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Could not start scan");
      setRun(null);
      return;
    }
    poll(data.runId);
  }

  const active = run && !DONE.includes(run.status);
  const pct =
    run?.status === "completed"
      ? 100
      : run && run.total
        ? Math.min(100, Math.round((run.processed / run.total) * 100))
        : 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Connection
            <StatusDot ok={status?.connectionConfigured} label="Connection" />
          </CardTitle>
          <CardDescription>
            {status?.connection
              ? `${status.connection} · IMAP App Password`
              : "No mailbox configured (set GMAIL_IMAP_USER / GMAIL_APP_PASSWORD)"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-2">
            <StatusDot ok={status?.model.ok} label="Model" />
            <span className="text-muted-foreground">Model:</span>
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs dark:bg-white/10">
              {status?.model.id ?? "…"}
            </code>
          </div>
          {status && !status.model.ok && (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              {status.model.detail}
            </span>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Scan inbox</CardTitle>
          <CardDescription>
            Fetches unread mail (metadata only — no message bodies leave your
            machine), then classifies it locally. Nothing in Gmail changes until
            you approve in Review.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.value}
                variant={limit === p.value ? "default" : "outline"}
                size="sm"
                disabled={Boolean(active)}
                onClick={() => setLimit(p.value)}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <Button
            onClick={start}
            disabled={Boolean(active) || !status?.connectionConfigured}
            className="w-full sm:w-auto"
          >
            {active ? (
              <>
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                Scanning…
              </>
            ) : (
              `Scan ${limit.toLocaleString()} unread`
            )}
          </Button>

          {run && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-xl border bg-muted/30 p-4"
            >
              <div className="flex items-center justify-between text-sm">
                <span
                  className={cn(run.status === "failed" && "text-destructive")}
                >
                  {STATUS_LABEL[run.status] ?? run.status}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {run.processed.toLocaleString()} /{" "}
                  {run.total.toLocaleString()}
                </span>
              </div>
              <Progress value={pct} />
              {run.status === "failed" && (
                <p className="text-xs text-destructive">
                  {run.errorText || "Scan failed"}
                </p>
              )}
              {run.status === "completed" && (
                <div className="flex items-center justify-between pt-1">
                  <Badge variant="secondary">
                    {run.succeeded || run.processed} classified
                  </Badge>
                  <Link
                    href="/review"
                    className="inline-flex cursor-pointer items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 active:translate-y-px"
                  >
                    Review suggestions →
                  </Link>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatusDot({ ok, label }: { ok?: boolean; label?: string }) {
  return (
    <span
      role="img"
      aria-label={`${label ?? "Status"}: ${ok ? "connected" : "not connected"}`}
      className={cn(
        "inline-block h-2 w-2 rounded-full",
        ok
          ? "bg-emerald-500"
          : "bg-muted-foreground/40 dark:bg-muted-foreground/60",
      )}
    />
  );
}

const STATUS_LABEL: Record<string, string> = {
  starting: "Preparing…",
  queued: "Queued",
  running: "Scanning…",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};
