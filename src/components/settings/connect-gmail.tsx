"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Gmail connected (full access)" },
  no_refresh_token: {
    ok: false,
    text: "No refresh token returned — revoke access at myaccount.google.com and retry.",
  },
  missing_code: { ok: false, text: "OAuth was cancelled." },
};

export function ConnectGmail({
  method,
  oauthConfigured,
}: {
  method?: string;
  oauthConfigured: boolean;
}) {
  useEffect(() => {
    const o = new URLSearchParams(window.location.search).get("oauth");
    if (!o) return;
    const m = MESSAGES[o] ?? { ok: false, text: `OAuth error: ${o}` };
    if (m.ok) toast.success(m.text);
    else toast.error(m.text);
    window.history.replaceState({}, "", "/settings");
  }, []);

  const isOauth = method === "oauth";

  return (
    <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 text-sm">
        <div className="font-medium">Full-access connection (Gmail API)</div>
        <p className="text-xs text-muted-foreground">
          Unlocks instant push, server-side filters, batch ops and Gmail’s
          category tabs. Requires a Google Cloud OAuth client.
        </p>
      </div>
      {isOauth ? (
        <Badge
          variant="secondary"
          className="shrink-0 text-emerald-600 dark:text-emerald-400"
        >
          connected
        </Badge>
      ) : oauthConfigured ? (
        <Button
          size="sm"
          className="shrink-0"
          onClick={() => {
            window.location.href = "/api/oauth/google/start";
          }}
        >
          Connect Gmail
        </Button>
      ) : (
        <Badge variant="secondary" className="shrink-0">
          not configured
        </Badge>
      )}
    </div>
  );
}
