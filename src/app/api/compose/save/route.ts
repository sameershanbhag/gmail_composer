import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { bootstrapConnectionFromEnv, connectionToProvider } from "@/lib/email/adapter";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    messageId?: string;
    draft?: string;
  };
  if (!body.messageId || !body.draft) {
    return NextResponse.json(
      { error: "messageId and draft required" },
      { status: 400 },
    );
  }
  const conn =
    (await bootstrapConnectionFromEnv()) ?? (await repo.listConnections())[0];
  if (!conn) {
    return NextResponse.json({ error: "No mailbox connected." }, { status: 400 });
  }
  const provider = await connectionToProvider(conn);
  try {
    const msg = await provider.getMessage(body.messageId, {
      format: "metadata",
    });
    const subject = /^re:/i.test(msg.subject)
      ? msg.subject
      : `Re: ${msg.subject}`;
    // Save a draft only — never sends.
    const res = await provider.createDraft({
      to: [msg.from],
      subject,
      text: body.draft,
      inReplyTo: msg.headers?.["message-id"],
      threadId: msg.threadId,
    });
    return NextResponse.json({ ok: true, id: res.id });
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
