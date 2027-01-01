// A cluster agent of the replay: the real claim loop and the real client over the floor's routes, one tick at a time, stopped where it asks for the brief. Its launcher reaches no cluster: a launch succeeds or fails as the step says.
import type { Server } from "@hapi/hapi";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { runClaimLoop } from "../../packages/agent-runner/src/claim-loop.js";
import type { AgentLauncher } from "../../packages/agent-runner/src/agent-launcher.js";
import { createStoppable } from "../../packages/agent-runner/src/stoppable.js";
import { SERVICE_TOKEN } from "./given-up-floor.js";

export const CLUSTER = "east";
export const LAUNCH_ERROR = "the launch failed";
export const REFUSAL = "this cluster can never launch it";

const NO_CONTENT = 204;
const FLOOR_URL = "http://floor.test";

export type Launch = "succeeds" | "fails";

/** A promise and the call that resolves it. */
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

interface Held {
  answer: () => void;
  ticked: Promise<void>;
}

export class ClusterAgent {
  /** The visits this agent made an Agent for and has not deleted. */
  private readonly agents = new Set<string>();
  private readonly stoppable = createStoppable();
  private refusals = 0;
  private held: Held | null = null;
  private launching: Launch = "fails";

  constructor(private readonly server: Server) {}

  /** How many dispatches this agent dead-lettered: a dead-letter counts an attempt of its own, which is no failed launch. */
  get deadLettered(): number {
    return this.refusals;
  }

  get launched(): string[] {
    return [...this.agents];
  }

  get stopped(): boolean {
    return !this.stoppable.running();
  }

  /** Told to stop: the tick in hand is finished and no other claims. */
  stop(): void {
    this.stoppable.stop();
  }

  /** The permanent fail a worker sends for the dispatch it holds; the tick that held it is left behind. */
  async failForGood(dispatchId: string): Promise<void> {
    if (!this.held) return;
    this.held = null;
    await this.client(async () => {}).events.deadLetter(dispatchId, REFUSAL);
  }

  /** A tick that claims a dispatch waits at the brief until it is answered; one that claims nothing just ends. */
  async claim(): Promise<void> {
    const asking = deferred<() => void>();
    const gate = deferred<void>();
    const ticked = this.tick(async () => {
      asking.resolve(() => gate.resolve());
      await gate.promise;
    });
    const answer = await Promise.race([asking.promise, ticked.then(() => null)]);

    if (answer) this.held = { answer, ticked };
  }

  async answer(launching: Launch): Promise<void> {
    const { held } = this;

    if (!held) return;
    this.held = null;
    this.launching = launching;
    held.answer();
    await held.ticked;
  }

  private tick(beforeBrief: () => Promise<void>): Promise<void> {
    let rests = 0;

    return runClaimLoop({
      floor: this.client(beforeBrief),
      clusterId: CLUSTER,
      tags: ["kind:agent"],
      launcher: this.launcher(),
      logName: "replay",
      sleep: async () => {
        rests += 1;
      },
      running: () => rests === 0 && this.stoppable.running(),
      onError: (error) => {
        throw error;
      },
    });
  }

  private client(beforeBrief: () => Promise<void>) {
    return createFloorClient({ url: FLOOR_URL, token: serviceToken(SERVICE_TOKEN), fetchFn: this.fetchOver(beforeBrief) });
  }

  private launcher(): AgentLauncher {
    return {
      name: "replay",
      launch: async (visitId) => {
        if (this.launching === "fails") throw new Error(LAUNCH_ERROR);
        this.agents.add(visitId);
      },
      abort: async (visitId) => {
        this.agents.delete(visitId);
      },
      ended: async () => [],
    };
  }

  /** The client's HTTP, put into the floor's own server. */
  private fetchOver(beforeBrief: () => Promise<void>): typeof fetch {
    return async (input, init = {}) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith("/brief")) await beforeBrief();
      this.countRefusal(url.pathname, init);

      return injected(this.server, url, init);
    };
  }

  private countRefusal(path: string, { body }: RequestInit): void {
    if (path.endsWith("/fail") && String(body).includes('"permanent":true')) this.refusals += 1;
  }
}

async function injected(server: Server, { pathname, search }: URL, init: RequestInit): Promise<Response> {
  const answered = await server.inject({ method: init.method!, url: `${pathname}${search}`, headers: init.headers as Record<string, string>, payload: init.body as string | undefined });
  const body = answered.statusCode === NO_CONTENT ? null : answered.payload;

  return new Response(body, { status: answered.statusCode, headers: { "content-type": String(answered.headers["content-type"]) } });
}
