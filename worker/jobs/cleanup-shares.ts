import { dispatchWorkflow } from "../github.js";
import type { CronJob } from "../types.js";

export const cleanupSharesJob: CronJob = {
  async run(env) {
    await dispatchWorkflow(env, "cleanup-shares.yml");
  },
};
