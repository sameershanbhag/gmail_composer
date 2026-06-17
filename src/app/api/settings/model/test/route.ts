import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import {
  buildProvider,
  MODEL_PRESETS,
  type ProviderKindId,
} from "@/lib/classify/provider-config";

export const runtime = "nodejs";

async function POSTHandler(req: Request) {
  const body = (await req.json()) as {
    kind?: ProviderKindId;
    baseURL?: string;
    model?: string;
    apiKey?: string;
  };
  const kind = body.kind ?? "local";
  const preset = MODEL_PRESETS[kind] ?? MODEL_PRESETS.local;
  const provider = await buildProvider({
    kind,
    baseURL: body.baseURL || preset.baseURL,
    model: body.model || preset.model,
    apiKey: body.apiKey, // if provided, test with it; else the stored key
  });
  const health = await provider.healthCheck();
  return NextResponse.json(health);
}

export const POST = withTenantRoute(POSTHandler);
