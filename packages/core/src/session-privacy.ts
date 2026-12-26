/** Private session instructions belong only to the manager's plan, never tool output or proposal history. */
export function withoutRunSteps<T extends object>(session: T): Omit<T, "runSteps"> {
  const copy = { ...session };
  if ("runSteps" in copy) delete copy.runSteps;
  return copy;
}
