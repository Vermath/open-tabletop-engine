type MaintenanceTrigger = "startup" | "interval";

/** Dispatch startup and periodic runs without keeping a shutting-down server alive. */
export function maintenanceSchedule(
  run: (trigger: MaintenanceTrigger) => Promise<void>,
  runOnStart: boolean,
  intervalSeconds?: number
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    start() {
      if (runOnStart) void run("startup");
      if (intervalSeconds === undefined) return;
      timer = setInterval(() => void run("interval"), Math.max(100, Math.round(intervalSeconds * 1000)));
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    }
  };
}
