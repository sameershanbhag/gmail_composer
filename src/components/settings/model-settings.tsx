"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface Preset {
  label: string;
  baseURL: string;
  model: string;
  needsKey: boolean;
  hint?: string;
}
type Kind = "local" | "openai" | "openrouter" | "anthropic" | "custom";

export function ModelSettings() {
  const [presets, setPresets] = useState<Record<string, Preset>>({});
  const [kind, setKind] = useState<Kind>("local");
  const [baseURL, setBaseURL] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; detail?: string } | null>(
    null,
  );

  useEffect(() => {
    fetch("/api/settings/model")
      .then((r) => r.json())
      .then((d) => {
        setPresets(d.presets);
        setKind(d.config.kind);
        setBaseURL(d.config.baseURL);
        setModel(d.config.model);
        setHasApiKey(d.config.hasApiKey);
      })
      .catch(() => {});
  }, []);

  function choosePreset(k: Kind) {
    setKind(k);
    const p = presets[k];
    if (p && k !== "custom") {
      setBaseURL(p.baseURL);
      setModel(p.model);
    }
    setResult(null);
  }

  const needsKey = presets[kind]?.needsKey;

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      const r = await fetch("/api/settings/model/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, baseURL, model, apiKey: apiKey || undefined }),
      }).then((x) => x.json());
      setResult(r);
      if (r.ok) toast.success("Connection OK");
      else toast.error(r.detail || "Test failed");
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const r = await fetch("/api/settings/model", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, baseURL, model, apiKey: apiKey || undefined }),
      });
      const d = await r.json();
      if (!r.ok) {
        toast.error(d.error || "Save failed");
        return;
      }
      setHasApiKey(d.config.hasApiKey);
      setApiKey("");
      toast.success("Model settings saved");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Model</h2>
        {result && (
          <span
            role="status"
            aria-live="polite"
            className={cn(
              "flex items-center gap-1 text-xs",
              result.ok
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-destructive",
            )}
          >
            {result.ok ? (
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <XCircle aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {result.detail}
          </span>
        )}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="model-provider">Provider</Label>
        <Select value={kind} onValueChange={(v) => choosePreset((v ?? "local") as Kind)}>
          <SelectTrigger id="model-provider" aria-label="Provider">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(presets).map(([k, p]) => (
              <SelectItem key={k} value={k}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {presets[kind]?.hint && (
          <p className="text-xs text-muted-foreground">{presets[kind].hint}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="model-endpoint">Endpoint</Label>
          <Input
            id="model-endpoint"
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
            placeholder="https://…/v1"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="model-id">Model</Label>
          <Input
            id="model-id"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="model id"
          />
        </div>
      </div>

      {needsKey && (
        <div className="grid gap-2">
          <Label htmlFor="model-apikey" className="flex items-center gap-2">
            API key
            {hasApiKey && <Badge variant="secondary">saved</Badge>}
          </Label>
          <Input
            id="model-apikey"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={hasApiKey ? "•••••••• (leave blank to keep)" : "sk-…"}
          />
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="outline" onClick={test} disabled={testing}>
          {testing && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Test connection
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>

      <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
        Local models are free + private. A Claude Pro/Max <em>subscription</em>{" "}
        can’t power an app (Anthropic ToS) — use a local model, or an API key
        (OpenAI, or OpenRouter for Claude + GPT + Llama).
      </p>
    </section>
  );
}
