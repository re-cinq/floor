// One connection of the Postgres wire protocol, as much of it as node-postgres speaks to the floor: the startup, a simple query, and an extended query of one statement.
import type { Socket } from "node:net";
import { boundParams, cstring, extendedAnswer, simpleAnswer, startupReply, type Answer } from "./wire.js";

export type { Answer };

export interface Backend {
  /** False when the database cannot be reached, so the connection is cut. */
  connect: (replica: string) => boolean;
  answer: (replica: string, statement: string, params: string[]) => Answer | Promise<Answer>;
}

const SSL_REQUEST = 80877103;
const LENGTH_BYTES = 4;
const HEADER_BYTES = 5;

export class Connection {
  private database = "";
  private buffer = Buffer.alloc(0);
  private statement = "";
  private params: string[] = [];
  private turn: Promise<void> = Promise.resolve();
  constructor(
    private readonly socket: Socket,
    private readonly backend: Backend,
  ) {
    socket.on("error", () => undefined);
    socket.on("data", (chunk: Buffer) => this.read(chunk));
  }

  get replica(): string {
    return this.database;
  }

  private read(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.takeOne()) continue;
  }

  /** A startup message has no type byte; every later one has. */
  private typeBytes(): number {
    return this.database ? 1 : 0;
  }

  private takeOne(): boolean {
    const typed = this.typeBytes();

    if (this.buffer.length < typed + LENGTH_BYTES) return false;
    const length = this.buffer.readInt32BE(typed) + typed;

    if (this.buffer.length < length) return false;
    const message = this.buffer.subarray(0, length);

    this.buffer = this.buffer.subarray(length);
    if (!typed) this.startUp(message.subarray(LENGTH_BYTES));
    if (typed) this.handle(String.fromCharCode(message[0]!), message.subarray(HEADER_BYTES));

    return true;
  }

  private handle(type: string, body: Buffer): void {
    if (type === "Q") return this.run(cstring(body, 0).text, [], simpleAnswer);
    if (type === "P") this.statement = cstring(body, cstring(body, 0).end).text;
    if (type === "B") this.params = boundParams(body);
    if (type === "S") this.run(this.statement, this.params, extendedAnswer);
    if (type === "X") this.socket.end();
  }

  private startUp(body: Buffer): void {
    if (body.readInt32BE(0) === SSL_REQUEST) return void this.socket.write("N");
    const words = body.subarray(LENGTH_BYTES).toString().split("\0");

    this.database = words[words.indexOf("database") + 1]!;
    if (!this.backend.connect(this.database)) return void this.socket.destroy();
    this.socket.write(startupReply());
  }

  private run(statement: string, params: string[], encode: (answer: Answer) => Buffer): void {
    this.turn = this.turn.then(async () => {
      const answer = await this.backend.answer(this.database, statement, params);

      if (!this.socket.destroyed) this.socket.write(encode(answer));
    });
  }
}
