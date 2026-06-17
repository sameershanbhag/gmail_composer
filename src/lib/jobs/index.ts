import { env } from "@/lib/env";
import { localRunner } from "./local-runner";
import type { JobRunner } from "./types";

/**
 * Vercel Workflow runner (Track B). Each job decomposes into many SHORT "use
 * step" functions (a 15-45 min monolithic step would exceed even the beta
 * maxDuration — durability comes from short steps, not from any step being
 * exempt). Stubbed until JOB_RUNNER=workflow is wired with the WDK modules.
 */
const workflowRunner: JobRunner = {
  async startScan() {
    throw new Error("JOB_RUNNER=workflow is not yet wired (M8 Track B).");
  },
  async startApply() {
    throw new Error("JOB_RUNNER=workflow is not yet wired (M8 Track B).");
  },
  async startExtract() {
    throw new Error("JOB_RUNNER=workflow is not yet wired (M8 Track B).");
  },
  async cancel() {
    throw new Error("JOB_RUNNER=workflow is not yet wired (M8 Track B).");
  },
};

export const jobs: JobRunner =
  env.JOB_RUNNER === "workflow" ? workflowRunner : localRunner;

export type { JobRunner } from "./types";
