import type { Env } from "./types.js";

export async function dispatchWorkflow(
  env: Env,
  workflowFile: string,
  ref = "main",
): Promise<void> {
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${workflowFile}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10",
      "Content-Type": "application/json",
      "User-Agent": "monst-db-cron-dispatcher",
    },
    body: JSON.stringify({ ref }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Failed to dispatch ${workflowFile}: ${res.status} ${res.statusText} - ${body}`,
    );
  }
}
