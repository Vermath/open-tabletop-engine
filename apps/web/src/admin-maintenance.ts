import type { AdminJob, AdminSnapshot } from "./api.js";

export type AdminRefresh = "maintenance" | { job: AdminJob; previous?: AdminJob };

/** Use only a server-confirmed transition from the inspected row. The next
 * maintenance read reconciles sort ties, the rolling limit and worker changes. */
export function applyConfirmedJob(data: AdminSnapshot, { job, previous }: Exclude<AdminRefresh, string>): AdminSnapshot {
  const current = data.jobs.find((row) => row.id === job.id);
  const updated = Date.parse(job.updatedAt);
  if (!Number.isFinite(updated)) return data;
  if (previous) {
    if (!current || previous.id !== job.id || current.type !== job.type ||
      current.updatedAt !== previous.updatedAt || current.status !== previous.status ||
      updated < Date.parse(current.updatedAt)) return data;
  } else if (current) return data;

  const jobs = current
    ? data.jobs.map((row) => row.id === job.id ? job : row)
    : [...data.jobs, job];
  jobs.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { ...data, jobs: jobs.slice(0, 12) };
}
