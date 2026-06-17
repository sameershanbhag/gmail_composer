import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { bootstrapConnectionFromEnv, connectionToProvider } from "@/lib/email/adapter";
import * as repo from "@/lib/db/repo";
import { resolveModelProvider } from "@/lib/classify/provider-config";
import { generateDraft } from "@/lib/compose/draft";

export const runtime = "nodejs";
export const maxDuration = 120;

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    messageId?: string;
    instruction?: string;
  };
  if (!body.messageId) {
    return NextResponse.json({ error: "messageId required" }, { status: 400 });
  }
  const conn =
    (await bootstrapConnectionFromEnv()) ?? (await repo.listConnections())[0];
  if (!conn) {
    return NextResponse.json({ error: "No mailbox connected." }, { status: 400 });
  }
  const provider = await connectionToProvider(conn);
  try {
    const model = await resolveModelProvider();
    const msg = await provider.getMessage(body.messageId, { format: "full" });
    const draft = await generateDraft(
      model,
      {
        from: msg.from,
        subject: msg.subject,
        body: msg.text,
        snippet: msg.snippet,
      },
      body.instruction,
    );
    const subject = /^re:/i.test(msg.subject)
      ? msg.subject
      : `Re: ${msg.subject}`;
    return NextResponse.json({ draft, to: msg.from, subject });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 },
    );
  } finally {
    await provider.close();
  }
}

export const POST = withTenantRoute(POSTHandler);
