import { NextResponse } from "next/server";
import { signIn } from "@/lib/auth/auth";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
  };
  const res = await signIn({
    email: body.email ?? "",
    password: body.password ?? "",
  });
  if ("error" in res) {
    return NextResponse.json({ error: res.error }, { status: 401 });
  }
  await setSessionCookie(res.token);
  return NextResponse.json({ ok: true });
}
