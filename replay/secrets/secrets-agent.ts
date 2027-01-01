// One cluster's agent keeping repository secrets: the real secret sync, over the floor's server, doing one thing of a round at a time.
import { createHash } from "node:crypto";
import { ClusterAgentProcess } from "../cluster-agent/cluster-agent.js";
import type { Intercept } from "../cluster-agent/floor-http.js";
import type { ReplayedFloor } from "../floor.js";
import type { SecretsKube } from "./secrets-kube.js";

const REPORT_EVERY_MS = 60_000;
const KEY_ID_LENGTH = 16;
const STATUS_OK = 200;
const NO_CONTENT = 204;

const answered = (status: number, body: string | null = null) => new Response(body, { status, headers: { "content-type": "application/json" } });
const noChanges: Round["changes"] = async () => answered(STATUS_OK, "[]");

type Send = Parameters<Intercept>[1];
type Request = Parameters<Intercept>[0];
type Outcome = "made" | "failed";

interface Round {
  /** Whether the floor is told the agent's sealing key. */
  tellsKey: (request: Request, send: Send) => Promise<Response>;
  changes: (request: Request, send: Send) => Promise<Response>;
  /** The outcome whose settlement reaches the floor. */
  settles?: Outcome;
}

const told: Round["tellsKey"] = (request, send) => send(request);
const withheld: Round["tellsKey"] = async () => answered(NO_CONTENT);

/** Asks the floor for the changes and hands the agent only as many as asked for. */
const firstChanges = (count: number): Round["changes"] => async (request, send) => {
  const response = await send(request);

  if (response.status !== STATUS_OK) return response;
  const changes = (await response.json()) as unknown[];

  return answered(STATUS_OK, JSON.stringify(changes.slice(0, count)));
};

export class SecretsAgent {
  private clock = 0;
  private process!: ClusterAgentProcess;
  private heldKeyId = "";

  constructor(
    private readonly floor: ReplayedFloor,
    readonly kube: SecretsKube,
    private readonly clusterId: string,
    token: string,
  ) {
    this.use(token);
  }

  /** The id of the sealing key the running process holds. */
  get keyId(): string {
    return this.heldKeyId;
  }

  /** The agent with another token, which is another process with another key pair. */
  use(token: string): void {
    this.process = new ClusterAgentProcess({ server: this.floor.server, kube: this.kube, clusterId: this.clusterId, token, now: () => this.clock });
    this.heldKeyId = "";
  }

  async report(): Promise<void> {
    await this.sync({ tellsKey: told, changes: noChanges });
  }

  /** A new process makes a new key pair and tells the floor of it at once. */
  async restart(): Promise<void> {
    await this.process.restart();
    await this.report();
  }

  async settleOldest(outcome: Outcome): Promise<void> {
    await this.sync({ tellsKey: withheld, changes: firstChanges(1), settles: outcome });
  }

  async ask(): Promise<void> {
    await this.sync({ tellsKey: withheld, changes: firstChanges(0) });
  }

  private async sync(round: Round): Promise<void> {
    this.clock += REPORT_EVERY_MS;
    await this.process.syncSecrets(this.intercept(round));
  }

  private intercept({ tellsKey, changes, settles }: Round): Intercept {
    return async (request, send) => {
      if (request.method === "GET") return changes(request, send);

      if (request.method === "PUT") {
        this.heldKeyId = keyIdOf(request.body!);

        return tellsKey(request, send);
      }

      const failed = "error" in (JSON.parse(request.body!) as object);

      return failed === (settles === "failed") ? send(request) : answered(NO_CONTENT);
    };
  }
}

function keyIdOf(body: string): string {
  const { sealingKey } = JSON.parse(body) as { sealingKey: string };

  return createHash("sha256").update(Buffer.from(sealingKey, "base64")).digest("hex").slice(0, KEY_ID_LENGTH);
}
