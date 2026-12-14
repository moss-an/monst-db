import { dispatchWorkflow } from "../github.js";
import type { CronJob } from "../types.js";

export const syncMonstersJob: CronJob = {
  cron: "0 6,18 * * *",
  async run(env) {
    await dispatchWorkflow(env, "sync-monsters.yml");
  },
};
