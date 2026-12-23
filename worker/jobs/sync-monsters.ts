import { dispatchWorkflow } from "../github.js";
import type { CronJob } from "../types.js";

export const syncMonstersJob: CronJob = {
  async run(env) {
    await dispatchWorkflow(env, "sync-monsters.yml");
  },
};
