// The in-memory stand-ins for the advisory lease and the database probe: one lease at a time per floor, and a database that is always there.
import type { ReadinessProbe } from "./database-probe.js";
import type { Lease } from "./lease.js";

export const memoryProbe: ReadinessProbe = {
  reachable: async () => true,
  close: async () => undefined,
};

class MemoryLease implements Lease {
  private released = false;

  constructor(private readonly onRelease: () => void) {}

  async isHeld(): Promise<boolean> {
    return !this.released;
  }

  async release(): Promise<void> {
    if (this.released) return;

    this.released = true;
    this.onRelease();
  }
}

/** Each call builds its own slot, so two floors never contend for one lease. */
export function createMemoryLeaseSlot(): () => Promise<Lease | null> {
  let held = false;

  return async () => {
    if (held) return null;

    held = true;

    return new MemoryLease(() => {
      held = false;
    });
  };
}
