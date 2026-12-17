import { dispatchWorkflow } from "../github.js";
import type { CronJob } from "../types.js";

export const syncEventsJob: CronJob = {
  cron: "0 17 * * *",
  async run(env) {
    await dispatchWorkflow(env, "sync-events.yml");
  },
};
