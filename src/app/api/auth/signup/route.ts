import { NextResponse } from "next/server";
import { signUp } from "@/lib/auth/auth";
import { setSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    name?: string;
  };
  const res = await signUp({
    email: body.email ?? "",
    password: body.password ?? "",
    name: body.name,
  });
  if ("error" in res) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }
  await setSessionCookie(res.token);
  return NextResponse.json({ ok: true });
}
