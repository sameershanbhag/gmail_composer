import type { ExtractionKind } from "@/lib/classify/extract";

/**
 * The job seam (M8). Local mode = in-process runner (fire-and-forget, returns
 * immediately). SaaS = Vercel Workflow durable steps. Both implement this so
 * the API routes and /api/runs/[id] polling are identical either way.
 */
export interface JobRunner {
  startScan(
    runId: string,
    p: { connectionId: string; limit: number },
  ): Promise<void>;
  startApply(
    runId: string,
    p: { connectionId: string; category?: string },
  ): Promise<void>;
  startExtract(
    runId: string,
    p: { connectionId: string; kind: ExtractionKind; limit: number },
  ): Promise<void>;
  cancel(runId: string): Promise<boolean>;
}
