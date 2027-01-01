// One viewer's connection to the replayed floor, and what it shows of how it stands, said as the facts of the model.
import { once } from "node:events";
import { watch, type Told, type Watched } from "../../apps/api/src/live/live-fixtures.js";

const GOING_AWAY = 1001;
const READ_FAILED = 1011;
const ABNORMAL = 1006;
const LOST = [GOING_AWAY, READ_FAILED, ABNORMAL];

export interface Refusal {
  code: number;
  fullWith: number;
}

export class Viewing {
  private release?: () => void;
  private releaseReplay?: () => void;
  private refused?: Refusal;
  private left = false;
  private code?: number;
  private readonly watched: Watched;

  constructor(
    readonly viewer: string,
    private readonly after: number,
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

  get entries(): Told[] {
    return this.watched.frames.filter((frame) => frame.seq !== undefined && frame.type !== "caught_up");
  }

  get cursor(): number {
    return this.entries.at(-1)?.seq ?? this.after;
  }

  get isLost(): boolean {
    return !this.refused && !this.left && this.code !== undefined && LOST.includes(this.code);
  }

  get isReplayed(): boolean {
    return this.isThere && this.releaseReplay !== undefined;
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

  holdReplay(release: () => void): void {
    this.releaseReplay = release;
  }

  letReplayRead(): void {
    this.releaseReplay?.();
    this.releaseReplay = undefined;
  }

  /** Every frame the floor sent before its answer to this ping has arrived when it does. */
  async caughtUpWithServer(): Promise<void> {
    if (this.watched.socket.readyState === this.watched.socket.CONNECTING) await once(this.watched.socket, "open");
    const answered = once(this.watched.socket, "pong");

    this.watched.socket.ping();
    await answered;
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
