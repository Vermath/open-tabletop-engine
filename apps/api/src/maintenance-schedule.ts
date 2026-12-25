type MaintenanceTrigger = "startup" | "interval";

/** Dispatch startup and periodic runs without keeping a shutting-down server alive. */
export function maintenanceSchedule(
  run: (trigger: MaintenanceTrigger) => Promise<void>,
  runOnStart: boolean,
  intervalSeconds?: number
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const active = new Set<Promise<void>>();
  function dispatch(trigger: MaintenanceTrigger) {
    const task = run(trigger).finally(() => active.delete(task));
    active.add(task);
  }
  return {
    start() {
      if (runOnStart) dispatch("startup");
      if (intervalSeconds === undefined) return;
      timer = setInterval(() => dispatch("interval"), Math.max(100, Math.round(intervalSeconds * 1000)));
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      // A paired backup can be between its two exclusive sections while
      // waiting for remote objects. Let it finish before closing the store.
      const settled = await Promise.allSettled(active);
      const failed = settled.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
    }
  };
}
