// One viewer of the replayed floor, over a real WebSocket.
import { once } from "node:events";
import { WebSocket } from "ws";
import type { Told } from "../../apps/api/src/live/live-fixtures.js";

const TOO_MUCH = 1009;
const ABNORMAL = 1006;
const GOING_AWAY = 1001;
const READ_FAILED = 1011;
const LOST = [GOING_AWAY, TOO_MUCH, READ_FAILED, ABNORMAL];
const LOUD_BYTES = 5000;

export interface Dialled {
  url: string;
  token: string;
  /** A silent viewer answers no ping. */
  answersPings: boolean;
}

export class Viewer {
  readonly frames: Told[] = [];
  readonly socket: WebSocket;
  readonly closed: Promise<number>;
  private closedWith?: number;
  private turnedAway?: { code: number; fullWith: number };
  private held?: () => void;
  private hasBeenRead = false;

  constructor(
    readonly name: string,
    private readonly after: number,
    { url, token, answersPings }: Dialled,
  ) {
    const headers = token ? { authorization: `Bearer ${token}` } : {};

    this.socket = new WebSocket(url, { headers, autoPong: answersPings });
    this.socket.on("message", (said: Buffer) => this.frames.push(JSON.parse(said.toString()) as Told));
    this.socket.on("error", () => undefined);
    this.closed = once(this.socket, "close").then(([code]) => (this.closedWith = code as number));
  }

  get code(): number | undefined {
    return this.closedWith;
  }

  get refusal(): { code: number; fullWith: number } | undefined {
    return this.turnedAway;
  }

  /** Whether the floor's read of the run for this connection is held. */
  get isBeingRead(): boolean {
    return this.held !== undefined;
  }

  /** Whether the floor has read the run for this connection since it last was given every entry at the start. */
  get wasRead(): boolean {
    return this.hasBeenRead;
  }

  get localPort(): number {
    return (this.socket as unknown as Record<"_socket", { localPort: number }>)["_socket"].localPort;
  }

  holdRead(release: (() => void) | undefined): void {
    this.held = release;
  }

  letRead(): void {
    this.held?.();
    this.held = undefined;
    this.hasBeenRead = true;
  }

  forgetRead(): void {
    this.hasBeenRead = false;
  }

  refuse(refusal: { code: number; fullWith: number }): void {
    this.turnedAway = refusal;
  }

  get entries(): Told[] {
    return this.frames.filter((frame) => frame.seq !== undefined && frame.type !== "caught_up");
  }

  get cursor(): number {
    return this.entries.at(-1)?.seq ?? this.after;
  }

  get caughtUp(): boolean {
    return this.frames.some((frame) => frame.type === "caught_up");
  }

  get isLost(): boolean {
    return !this.refusal && this.code !== undefined && LOST.includes(this.code);
  }

  get isOpen(): boolean {
    return !this.refusal && this.code === undefined;
  }

  get standing(): string | { closedWith: number } {
    if (this.code === ABNORMAL) return "dropped";
    if (this.code !== undefined) return { closedWith: this.code };
    if (this.held) return "admitted";

    return this.caughtUp ? "following" : "replaying";
  }

  /** Says more in one message than a viewer may, and waits to be closed. */
  async sayTooMuch(): Promise<void> {
    this.socket.send("x".repeat(LOUD_BYTES));
    await this.closed;
  }

  async opened(): Promise<void> {
    if (this.socket.readyState === WebSocket.CONNECTING) await once(this.socket, "open");
  }

  /** Every frame the floor sent before its answer to this ping has arrived when it does. */
  async caughtUpWithServer(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSING) await this.closed;
    if (this.socket.readyState !== WebSocket.OPEN) return;
    const answered = once(this.socket, "pong");

    this.socket.ping();
    await Promise.race([answered, this.closed]);
  }
}
