// The run lock of the in-memory store, the counterpart of the row lock in SQL (lockRun): one holder per run at a time, the next waiting its turn. Not reentrant: work under it must not ask for the same run again.

export class MemoryRunLock {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(runId) ?? Promise.resolve();
    const done = previous.then(work);
    const tail = done.then(() => undefined, () => undefined);

    this.tails.set(runId, tail);
    void tail.then(() => this.tails.get(runId) === tail && this.tails.delete(runId));

    return done;
  }
}
