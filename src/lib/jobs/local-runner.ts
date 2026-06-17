import * as runner from "./runner";
import * as repo from "@/lib/db/repo";
import { runWithTenant } from "@/lib/auth/context";
import type { JobRunner } from "./types";

/**
 * A job runs outside the request, so it re-establishes the tenant context from
 * the run row (stamped at enqueue time). Wrapping the call here means the
 * existing runner.ts body and all its repo calls run scoped — no changes to it.
 */
async function inTenant(runId: string, fn: () => Promise<void>): Promise<void> {
  const run = await repo.getRunUnscoped(runId);
  await runWithTenant({ tenantId: run?.tenantId ?? "local", role: "owner" }, fn);
}

/**
 * Local in-process runner. start* kick off the work fire-and-forget and resolve
 * immediately; progress lands in the runs table. Zero behavior change.
 */
export const localRunner: JobRunner = {
  async startScan(runId, p) {
    void inTenant(runId, () => runner.startScan(runId, p));
  },
  async startApply(runId, p) {
    void inTenant(runId, () => runner.startApply(runId, p));
  },
  async startExtract(runId, p) {
    void inTenant(runId, () => runner.startExtract(runId, p));
  },
  async cancel(runId) {
    return runner.cancelRun(runId);
  },
};
