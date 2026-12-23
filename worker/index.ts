import { cleanupSharesJob } from "./jobs/cleanup-shares.js";
import { syncEventsJob } from "./jobs/sync-events.js";
import { syncMonstersJob } from "./jobs/sync-monsters.js";
import type {
  CronJob,
  Env,
  ExecutionContext,
  ScheduledController,
} from "./types.js";

function shouldRunJob(job: CronJob, controller: ScheduledController): boolean {
  const date = new Date(controller.scheduledTime);
  const utcHour = date.getUTCHours();
  const utcDay = date.getUTCDate();

  switch (job) {
    case syncMonstersJob:
      return utcHour === 6 || utcHour === 18;
    case syncEventsJob:
      return utcHour === 17;
    case cleanupSharesJob:
      // 毎月1日の 18:00 (UTC) に実行
      return utcDay === 1 && utcHour === 18;
    default:
      return false;
  }
}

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
    const matched = jobs.filter((job) => shouldRunJob(job, controller));

    if (matched.length === 0) {
      console.warn(
        `No job matched: cron=${controller.cron}, scheduledTime=${controller.scheduledTime}`,
      );
      return;
    }

    const task = (async () => {
      const results = await Promise.allSettled(
        matched.map((job) => job.run(env)),
      );
      const errors = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => r.reason);

      if (errors.length > 0) {
        throw new AggregateError(errors, `Cron job failed: ${controller.cron}`);
      }
    })();

    ctx.waitUntil(task);
  },
};
