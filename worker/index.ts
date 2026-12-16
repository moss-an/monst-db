import { cleanupSharesJob } from "./jobs/cleanup-shares.js";
import { syncEventsJob } from "./jobs/sync-events.js";
import { syncMonstersJob } from "./jobs/sync-monsters.js";
import type {
  CronJob,
  Env,
  ExecutionContext,
  ScheduledController,
} from "./types.js";

const jobs: readonly CronJob[] = [
  syncMonstersJob,
  cleanupSharesJob,
  syncEventsJob,
];

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const matched = jobs.filter((job) => job.cron === controller.cron);

    if (matched.length === 0) {
      console.warn(`Unhandled cron expression: ${controller.cron}`);
      return;
    }

    ctx.waitUntil(Promise.all(matched.map((job) => job.run(env))));
  },
};
