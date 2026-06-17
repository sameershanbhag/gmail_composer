import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import {
  getModelConfig,
  MODEL_PRESETS,
  saveModelConfig,
  type ProviderKindId,
} from "@/lib/classify/provider-config";

export const runtime = "nodejs";

async function GETHandler() {
  return NextResponse.json({
    config: await getModelConfig(),
    presets: MODEL_PRESETS,
  });
}

async function PATCHHandler(req: Request) {
  const body = (await req.json()) as {
    kind?: ProviderKindId;
    baseURL?: string;
    model?: string;
    apiKey?: string;
  };
  if (!body.kind || !MODEL_PRESETS[body.kind]) {
    return NextResponse.json({ error: "invalid provider kind" }, { status: 400 });
  }
  const preset = MODEL_PRESETS[body.kind];
  await saveModelConfig(
    {
      kind: body.kind,
      baseURL: body.baseURL || preset.baseURL,
      model: body.model || preset.model,
    },
    body.apiKey, // undefined → keep existing; "" → clear; value → set
  );
  return NextResponse.json({ config: await getModelConfig() });
}

export const GET = withTenantRoute(GETHandler);
export const PATCH = withTenantRoute(PATCHHandler);
