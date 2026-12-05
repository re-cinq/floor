import type { FloorListener, RunListener, RunNotifier } from "./run-notifier.js";

export class MemoryRunNotifier implements RunNotifier {
  private readonly runListeners = new Map<string, Set<RunListener>>();
  private readonly floorListeners = new Set<FloorListener>();

  async subscribe(runId: string, listener: RunListener): Promise<() => void> {
    this.runListeners.set(runId, new Set([...(this.runListeners.get(runId) ?? []), listener]));

    return () => void this.runListeners.get(runId)?.delete(listener);
  }

  async subscribeFloor(listener: FloorListener): Promise<() => void> {
    this.floorListeners.add(listener);

    return () => void this.floorListeners.delete(listener);
  }

  async close(): Promise<void> {
    this.runListeners.clear();
    this.floorListeners.clear();
  }

  /** Listeners are read when the notice is delivered, after the write returns, as PgRunNotifier reads them on arrival; a throw is uncaught, as in pg. */
  readonly entered = (run: string, kind: string): void => {
    queueMicrotask(() => {
      this.runListeners.get(run)?.forEach((listener) => listener.changed());
      if (kind === "record") return;
      this.floorListeners.forEach((listener) => listener.told({ run, kind }));
    });
  };
}
