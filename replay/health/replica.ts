// One replica of the api: the real process of apps/api, started with an environment of the replay's own.
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ZYGOTE = join(import.meta.dirname, "zygote.mjs");
const ROOT = join(import.meta.dirname, "../..");
const COMPILE_CACHE = join(tmpdir(), "floor-replay-compile-cache");
const LISTENING = /floor api listening on http:\/\/[^:]+:(\d+)/;

const SPARES = 6;
let spares: Promise<ChildProcess>[] = [];

export class Replica {
  private hasExited = false;
  private listeningOn?: number;
  private said = "";

  private constructor(private readonly child: ChildProcess) {
    child.stdout!.on("data", (chunk: Buffer) => this.hear(chunk));
    child.stderr!.on("data", (chunk: Buffer) => this.hear(chunk));
    child.on("exit", () => (this.hasExited = true));
  }

  static async start(environment: Record<string, string>): Promise<Replica> {
    refill();
    const replica = new Replica(await spares.shift()!);

    replica.child.send(environment);
    refill();

    return replica;
  }

  get exited(): boolean {
    return this.hasExited;
  }

  get port(): number | undefined {
    return this.listeningOn;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    if (this.exited) return;
    const gone = once(this.child, "exit");

    this.child.kill("SIGKILL");
    await gone;
  }

  private hear(chunk: Buffer): void {
    this.said += chunk.toString();
    const port = LISTENING.exec(this.said)?.[1];

    if (port) this.listeningOn = Number(port);
  }
}

export async function dropSpares(): Promise<void> {
  const left = await Promise.all(spares);

  spares = [];
  left.forEach((child) => child.kill("SIGKILL"));
}

function refill(): void {
  while (spares.length < SPARES) spares.push(spawnSpare());
}

async function spawnSpare(): Promise<ChildProcess> {
  const child = fork(ZYGOTE, { cwd: ROOT, env: { PATH: process.env.PATH, NODE_COMPILE_CACHE: COMPILE_CACHE }, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"] });

  await once(child, "message");

  return child;
}
