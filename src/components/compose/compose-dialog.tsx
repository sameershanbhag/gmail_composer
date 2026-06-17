"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface ComposeTarget {
  messageId: string;
  subject: string | null;
  from: string | null;
}

export function ComposeDialog({
  target,
  onClose,
}: {
  target: ComposeTarget | null;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft("");
  }, [target?.messageId]);

  async function generate() {
    if (!target) return;
    setGenerating(true);
    try {
      const d = await fetch("/api/compose/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: target.messageId }),
      }).then((r) => r.json());
      if (d.draft) setDraft(d.draft);
      else toast.error(d.error || "Couldn't draft a reply");
    } finally {
      setGenerating(false);
    }
  }

  async function save() {
    if (!target) return;
    setSaving(true);
    try {
      const r = await fetch("/api/compose/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: target.messageId, draft }),
      });
      const d = await r.json();
      if (r.ok) {
        toast.success("Saved as a Gmail draft (not sent)");
        onClose();
      } else toast.error(d.error || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Draft reply</DialogTitle>
          <DialogDescription className="truncate">
            {target?.subject || "(no subject)"} · {target?.from}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={10}
            placeholder={
              generating ? "Drafting…" : "Generate a draft, or write your reply…"
            }
            aria-label="Reply draft"
            className="w-full resize-y rounded-md border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <p className="text-xs text-muted-foreground">
            Saved as a draft in your mailbox — never sent automatically.
          </p>
        </div>

        <DialogFooter>
          {draft ? (
            <>
              <Button variant="outline" disabled={generating} onClick={generate}>
                {generating ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles aria-hidden="true" className="mr-1.5 h-4 w-4" />
                )}
                Regenerate
              </Button>
              <Button disabled={saving || !draft.trim()} onClick={save}>
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Save as draft
              </Button>
            </>
          ) : (
            <Button disabled={generating} onClick={generate}>
              {generating ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles aria-hidden="true" className="mr-1.5 h-4 w-4" />
              )}
              {generating ? "Drafting…" : "Generate draft"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
