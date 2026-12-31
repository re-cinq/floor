// One viewer's connection to the replayed floor, and what it shows of how it stands, said as the facts of the model.
import { watch, type Watched } from "../../apps/api/src/live/live-fixtures.js";

const ABNORMAL = 1006;

export interface Refusal {
  code: number;
  fullWith: number;
}

export class Viewing {
  private release?: () => void;
  private refused?: Refusal;
  private left = false;
  private code?: number;
  private readonly watched: Watched;

  constructor(
    readonly viewer: string,
    target: Parameters<typeof watch>[0],
  ) {
    this.watched = watch(target);
    this.watched.socket.on("close", (code) => (this.code = code));
  }

  get closed(): Promise<number> {
    return this.watched.closed;
  }

  get refusal(): Refusal | undefined {
    return this.refused;
  }

  get framesSent(): number {
    return this.watched.frames.length;
  }

  get isThere(): boolean {
    return !this.refused && !this.left && this.code === undefined;
  }

  get isBeingRead(): boolean {
    return this.isThere && this.release !== undefined;
  }

  get standing(): string | { closedWith: number } {
    if (this.left) return "gone";
    if (this.code === ABNORMAL) return "dropped";
    if (this.code !== undefined) return { closedWith: this.code };

    return this.release ? "admitted" : "replaying";
  }

  holdRead(release: () => void): void {
    this.release = release;
  }

  letRead(): void {
    this.release?.();
    this.release = undefined;
  }

  refuse(refusal: Refusal): void {
    this.refused = refusal;
  }

  async hangUp(): Promise<void> {
    this.watched.socket.close();
    await this.watched.closed;
    this.left = true;
  }
}
