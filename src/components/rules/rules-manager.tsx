"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  Loader2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CONDITION_FIELDS,
  CONDITION_OPS,
  type Condition,
  type RuleDefinition,
  type RuleOutcome,
} from "@/lib/rules/types";

interface RuleRow {
  id: string;
  name: string;
  description?: string | null;
  enabled: boolean;
  priority: number;
  origin: string;
  status?: string;
  conditionsJson: RuleDefinition | null;
  actionsJson: RuleOutcome[] | null;
}

const ACTIONS: { value: RuleOutcome["action"]; label: string }[] = [
  { value: "archive", label: "Archive" },
  { value: "trash", label: "Trash" },
  { value: "label", label: "Keep in inbox" },
];

function describe(def: RuleDefinition | null): string {
  if (!def?.conditions?.length) return "no conditions";
  const j = def.match === "all" ? " AND " : " OR ";
  return def.conditions
    .map((c) => {
      const f =
        c.field === "header" ? `header:${c.headerName ?? "?"}` : c.field;
      return c.op === "exists" ? `${f} exists` : `${f} ${c.op} "${c.value ?? ""}"`;
    })
    .join(j);
}

export function RulesManager({
  initialRules,
  categories,
}: {
  initialRules: RuleRow[];
  categories: string[];
}) {
  const [rules, setRules] = useState(initialRules);
  const [draft, setDraft] = useState<RuleRow | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);

  const proposed = rules.filter((r) => r.status === "proposed");
  const activeRules = rules.filter((r) => r.status !== "proposed");

  async function reload() {
    const d = await fetch("/api/rules").then((r) => r.json());
    setRules(d.rules as RuleRow[]);
  }

  async function toggle(r: RuleRow) {
    setRules((rs) =>
      rs.map((x) => (x.id === r.id ? { ...x, enabled: !r.enabled } : x)),
    );
    await fetch(`/api/rules/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !r.enabled }),
    });
  }

  async function remove(r: RuleRow) {
    setRules((rs) => rs.filter((x) => x.id !== r.id));
    await fetch(`/api/rules/${r.id}`, { method: "DELETE" });
  }

  async function analyze() {
    setAnalyzing(true);
    try {
      const res = await fetch("/api/rules/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minCount: 5 }),
      });
      const d = await res.json();
      await reload();
      const n = d.proposals?.length ?? 0;
      toast.success(
        n
          ? `${n} suggested rule${n > 1 ? "s" : ""} ready below`
          : "No strong patterns yet — scan more mail first",
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function accept(r: RuleRow) {
    setRules((rs) =>
      rs.map((x) =>
        x.id === r.id
          ? { ...x, status: "active", enabled: true, origin: "user" }
          : x,
      ),
    );
    await fetch(`/api/rules/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "active", enabled: true, origin: "user" }),
    });
    toast.success("Rule activated");
  }

  function newRule() {
    setDraft({
      id: "",
      name: "",
      description: "",
      enabled: true,
      priority: 100,
      origin: "user",
      conditionsJson: {
        match: "all",
        conditions: [{ field: "fromDomain", op: "contains", value: "" }],
      },
      actionsJson: [{ category: categories[0] ?? "Other", action: "archive" }],
    });
  }

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error("Name is required");
    const payload = {
      name: draft.name,
      description: draft.description,
      enabled: draft.enabled,
      priority: draft.priority,
      conditionsJson: draft.conditionsJson,
      actionsJson: draft.actionsJson,
    };
    setSaving(true);
    try {
      const res = draft.id
        ? await fetch(`/api/rules/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/rules", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      if (!res.ok) {
        toast.error("Could not save rule");
        return;
      }
      setDraft(null);
      await reload();
      toast.success("Rule saved");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-prose text-sm text-muted-foreground">
          Rules run before the AI — instant and free. First match wins (top to
          bottom). All matches still require your approval in Review.
        </p>
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={analyzing}
            onClick={analyze}
          >
            {analyzing ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles aria-hidden="true" className="mr-1.5 h-4 w-4" />
            )}
            {analyzing ? "Analyzing…" : "Analyze inbox"}
          </Button>
          <Button size="sm" onClick={newRule}>
            <Plus aria-hidden="true" className="mr-1.5 h-4 w-4" />
            New rule
          </Button>
        </div>
      </div>

      {proposed.length > 0 && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles aria-hidden="true" className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-medium">Suggested from your inbox</h2>
            <Badge variant="secondary" className="ml-auto">
              {proposed.length}
            </Badge>
          </div>
          <div className="space-y-2">
            {proposed.map((r) => {
              const o = r.actionsJson?.[0];
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.description}
                    </div>
                  </div>
                  {o && (
                    <Badge variant="outline" className="shrink-0">
                      {o.category} · {o.action}
                    </Badge>
                  )}
                  <div className="flex shrink-0 gap-2 sm:ml-auto">
                    <Button size="sm" onClick={() => accept(r)}>
                      Accept
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(r)}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="divide-y rounded-xl border bg-card">
        {activeRules.map((r) => {
          const outcome = r.actionsJson?.[0];
          return (
            <div
              key={r.id}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
            >
              <Switch
                checked={r.enabled}
                onCheckedChange={() => toggle(r)}
                aria-label={`Enable ${r.name}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{r.name}</span>
                  {r.origin === "builtin" && (
                    <Badge variant="secondary" className="h-4 px-1.5 text-xs">
                      built-in
                    </Badge>
                  )}
                  {outcome?.important && (
                    <Badge
                      variant="outline"
                      className="h-4 border-amber-500/30 px-1.5 text-xs text-amber-600 dark:text-amber-400"
                    >
                      important
                    </Badge>
                  )}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {describe(r.conditionsJson)}
                </div>
              </div>
              {outcome && (
                <Badge variant="outline" className="shrink-0">
                  {outcome.category} · {outcome.action}
                </Badge>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={() => setDraft(structuredClone(r))}
                aria-label={`Edit ${r.name}`}
              >
                <Pencil aria-hidden="true" className="h-4 w-4" />
              </Button>
              {r.origin !== "builtin" && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-destructive"
                  onClick={() => remove(r)}
                  aria-label={`Delete ${r.name}`}
                >
                  <Trash2 aria-hidden="true" className="h-4 w-4" />
                </Button>
              )}
            </div>
          );
        })}
        {activeRules.length === 0 && (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            <SlidersHorizontal
              aria-hidden="true"
              className="mx-auto mb-2 h-6 w-6 opacity-40"
            />
            <p>No rules yet.</p>
            <p className="mt-1 text-xs">
              Create one with “New rule”, or “Analyze inbox” for suggestions.
            </p>
          </div>
        )}
      </div>

      <RuleDialog
        draft={draft}
        categories={categories}
        saving={saving}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSave={save}
      />
    </div>
  );
}

function RuleDialog({
  draft,
  categories,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  draft: RuleRow | null;
  categories: string[];
  saving: boolean;
  onChange: (r: RuleRow) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!draft) return null;
  const def = draft.conditionsJson ?? { match: "all", conditions: [] };
  const outcome = draft.actionsJson?.[0] ?? {
    category: categories[0] ?? "Other",
    action: "archive" as const,
  };

  const setDef = (d: RuleDefinition) =>
    onChange({ ...draft, conditionsJson: d });
  const setOutcome = (o: RuleOutcome) =>
    onChange({ ...draft, actionsJson: [o] });
  const setCond = (i: number, patch: Partial<Condition>) =>
    setDef({
      ...def,
      conditions: def.conditions.map((c, idx) =>
        idx === i ? { ...c, ...patch } : c,
      ),
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{draft.id ? "Edit rule" : "New rule"}</DialogTitle>
        </DialogHeader>

        <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-2">
            <Label htmlFor="rule-name">Name</Label>
            <Input
              id="rule-name"
              value={draft.name}
              placeholder="e.g. Amazon order updates"
              onChange={(e) => onChange({ ...draft, name: e.target.value })}
            />
          </div>

          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label>Conditions</Label>
              <Select
                value={def.match}
                onValueChange={(v) =>
                  setDef({ ...def, match: v as "all" | "any" })
                }
              >
                <SelectTrigger className="h-8 w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Match all</SelectItem>
                  <SelectItem value="any">Match any</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {def.conditions.map((c, i) => (
              <div
                key={i}
                className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
              >
                <Select
                  value={c.field}
                  onValueChange={(v) =>
                    setCond(i, { field: v as Condition["field"] })
                  }
                >
                  <SelectTrigger aria-label="Field" className="h-8 w-full sm:w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONDITION_FIELDS.map((f) => (
                      <SelectItem key={f.value} value={f.value}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {c.field === "header" && (
                  <Input
                    className="h-8 w-full sm:w-32"
                    placeholder="header name"
                    aria-label="Header name"
                    value={c.headerName ?? ""}
                    onChange={(e) => setCond(i, { headerName: e.target.value })}
                  />
                )}
                <Select
                  value={c.op}
                  onValueChange={(v) =>
                    setCond(i, { op: v as Condition["op"] })
                  }
                >
                  <SelectTrigger aria-label="Operator" className="h-8 w-full sm:w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONDITION_OPS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {c.op !== "exists" && (
                  <Input
                    className="h-8 w-full flex-1 sm:w-auto"
                    placeholder="value"
                    aria-label="Value"
                    value={c.value ?? ""}
                    onChange={(e) => setCond(i, { value: e.target.value })}
                  />
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 self-end text-muted-foreground hover:text-destructive sm:self-auto"
                  aria-label="Remove condition"
                  onClick={() =>
                    setDef({
                      ...def,
                      conditions: def.conditions.filter((_, idx) => idx !== i),
                    })
                  }
                >
                  <Trash2 aria-hidden="true" className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() =>
                setDef({
                  ...def,
                  conditions: [
                    ...def.conditions,
                    { field: "subject", op: "contains", value: "" },
                  ],
                })
              }
            >
              <Plus aria-hidden="true" className="mr-1.5 h-4 w-4" />
              Add condition
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Category</Label>
              <Select
                value={outcome.category}
                onValueChange={(v) =>
                  setOutcome({ ...outcome, category: v ?? outcome.category })
                }
              >
                <SelectTrigger aria-label="Category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Action</Label>
              <Select
                value={outcome.action}
                onValueChange={(v) =>
                  setOutcome({ ...outcome, action: v as RuleOutcome["action"] })
                }
              >
                <SelectTrigger aria-label="Action">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACTIONS.map((a) => (
                    <SelectItem key={a.value} value={a.value}>
                      {a.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label>Flag as important</Label>
              <p className="text-xs text-muted-foreground">
                Surfaces in “Needs attention”.
              </p>
            </div>
            <Switch
              aria-label="Flag as important"
              checked={Boolean(outcome.important)}
              onCheckedChange={(v) => setOutcome({ ...outcome, important: v })}
            />
          </div>

          <div className="grid w-32 gap-2">
            <Label htmlFor="rule-priority">Priority</Label>
            <Input
              id="rule-priority"
              type="number"
              value={draft.priority}
              onChange={(e) =>
                onChange({ ...draft, priority: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={onSave} disabled={saving}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {saving ? "Saving…" : "Save rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
