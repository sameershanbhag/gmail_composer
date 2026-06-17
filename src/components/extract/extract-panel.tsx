"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, ScanText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

interface Field {
  key: string;
  label: string;
}
interface KindMeta {
  kind: string;
  label: string;
  description: string;
  fields: Field[];
}
interface Row {
  id: string;
  messageId: string;
  fields: Record<string, string>;
  from: string | null;
  subject: string | null;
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
const DONE = ["completed", "failed", "cancelled"];

export function ExtractPanel({ kinds }: { kinds: KindMeta[] }) {
  const [active, setActive] = useState(kinds[0]?.kind ?? "receipt");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const def = kinds.find((k) => k.kind === active) ?? kinds[0];

  const load = useCallback(async (kind: string) => {
    setLoading(true);
    try {
      const d = await fetch(`/api/extract?kind=${kind}`).then((r) => r.json());
      setRows((d.rows ?? []) as Row[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(active);
  }, [active, load]);
  useEffect(
    () => () => void (timer.current && clearInterval(timer.current)),
    [],
  );

  function poll(runId: string) {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      const r: Run = await fetch(`/api/runs/${runId}`).then((x) => x.json());
      setRun(r);
      if (DONE.includes(r.status)) {
        if (timer.current) clearInterval(timer.current);
        await load(active);
        if (r.status === "completed")
          toast.success(`Found ${r.succeeded} in ${r.total} emails`);
        else toast.error(r.errorText || "Extraction failed");
      }
    }, 1500);
  }

  async function runExtract() {
    setRun({
      id: "",
      status: "running",
      total: 0,
      processed: 0,
      succeeded: 0,
      failed: 0,
    });
    const res = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: active, limit: 30 }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Could not start extraction");
      setRun(null);
      return;
    }
    poll(d.runId);
  }

  const running = run && !DONE.includes(run.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {kinds.map((k) => (
          <Button
            key={k.kind}
            size="sm"
            variant={active === k.kind ? "default" : "outline"}
            onClick={() => setActive(k.kind)}
          >
            {k.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-prose text-sm text-muted-foreground">
          {def?.description}. Reads up to 30 matching email bodies on demand and
          pulls the fields out — nothing is sent anywhere but your model.
        </p>
        <Button
          size="sm"
          className="shrink-0"
          disabled={Boolean(running)}
          onClick={runExtract}
        >
          {running ? (
            <>
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              Extracting…
            </>
          ) : (
            "Run extraction"
          )}
        </Button>
      </div>

      {run && running && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-xl border bg-muted/30 p-4"
        >
          <div className="flex justify-between text-sm">
            <span>Extracting…</span>
            <span className="text-muted-foreground tabular-nums">
              {run.processed}/{run.total} · {run.succeeded} found
            </span>
          </div>
          <Progress
            value={run.total ? Math.round((run.processed / run.total) * 100) : 0}
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-4 py-3 text-sm font-medium">
          {def?.label}{" "}
          <span className="text-muted-foreground">· {rows.length}</span>
        </div>
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-8 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-muted-foreground">
            <ScanText
              aria-hidden="true"
              className="mx-auto mb-2 h-6 w-6 opacity-40"
            />
            Nothing extracted yet. Click “Run extraction”.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  {def?.fields.map((f) => (
                    <th key={f.key} className="px-4 py-2 font-medium">
                      {f.label}
                    </th>
                  ))}
                  <th className="px-4 py-2 font-medium">Email</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b transition-colors last:border-0 hover:bg-muted/40"
                  >
                    {def?.fields.map((f) => (
                      <td
                        key={f.key}
                        className="px-4 py-2 font-medium whitespace-nowrap"
                      >
                        {r.fields[f.key] ?? "—"}
                      </td>
                    ))}
                    <td className="max-w-xs truncate px-4 py-2 text-muted-foreground">
                      {r.subject}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
