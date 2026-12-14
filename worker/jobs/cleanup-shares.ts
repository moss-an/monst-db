import { dispatchWorkflow } from "../github.js";
import type { CronJob } from "../types.js";

export const cleanupSharesJob: CronJob = {
  cron: "30 18 1 * *",
  async run(env) {
    await dispatchWorkflow(env, "cleanup-shares.yml");
  },
};
