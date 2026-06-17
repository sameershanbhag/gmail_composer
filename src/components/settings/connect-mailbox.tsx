"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ConnectMailbox({ current }: { current?: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState(current ?? "");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, appPassword: pw }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Could not connect");
        return;
      }
      toast.success(`Connected ${d.email}`);
      setPw("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={connect} className="space-y-3 border-t pt-3">
      <div>
        <p className="text-sm font-medium">Connect with an App Password</p>
        <p className="text-xs text-muted-foreground">
          Turn on 2-Step Verification, then create an App Password at{" "}
          <a
            href="https://myaccount.google.com/apppasswords"
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            myaccount.google.com/apppasswords
          </a>{" "}
          — no Google Cloud setup needed.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="cm-email">Gmail address</Label>
          <Input
            id="cm-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@gmail.com"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cm-pw">App password</Label>
          <Input
            id="cm-pw"
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="16-character app password"
          />
        </div>
      </div>
      <Button type="submit" size="sm" disabled={busy}>
        {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
        {current ? "Reconnect mailbox" : "Connect mailbox"}
      </Button>
    </form>
  );
}
