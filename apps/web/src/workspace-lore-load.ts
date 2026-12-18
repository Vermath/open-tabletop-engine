export async function settleWorkspaceLoreLoad<T>(
  load: Promise<T>,
  requestIsCurrent: () => boolean,
  onSuccess: (value: T) => void,
  onError: (error: unknown) => void
): Promise<void> {
  try {
    const value = await load;
    if (requestIsCurrent()) onSuccess(value);
  } catch (error) {
    if (requestIsCurrent()) onError(error);
  }
}

/** A completed save can outlive its editor. Check both sides of any follow-up request. */
export function workspaceLoreCallbacks(options: {
  current(): boolean;
  refresh(): Promise<unknown>;
  reload(): void;
  status(message: string): void;
}) {
  return {
    async onRefreshSharedState() {
      if (!options.current()) return;
      await options.refresh();
      if (options.current()) options.reload();
    },
    onStatus(message: string) {
      if (options.current()) options.status(message);
    },
  };
}
