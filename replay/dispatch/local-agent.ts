// The local agents of a replay: the real claim loop and the real client over the floor's routes, one tick at a time, stopped where it asks for the brief.
import type { Server } from "@hapi/hapi";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import type { AgentLauncher } from "../../packages/agent-runner/src/agent-launcher.js";
import { runClaimLoop } from "../../packages/agent-runner/src/claim-loop.js";
import { serviceHeaders } from "../blobs/floor.js";

const NO_CONTENT = 204;
const FLOOR_URL = "http://floor.test";
const CLUSTER = "east";
const TAGS = ["kind:agent", `cluster:${CLUSTER}`];

/** A promise and the call that resolves it. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

interface HeldTick {
  answer: () => void;
  ticked: Promise<void>;
}

export class LocalAgent {
  private held: HeldTick | null = null;
  private floorLost = false;

  constructor(
    private readonly server: Server,
    private readonly launcher: AgentLauncher,
  ) {}

  /** One tick: a claimed dispatch waits at its brief until it is answered; anything else it claims it settles. */
  async tick(): Promise<void> {
    const asked = deferred();
    const gate = deferred();
    const ticked = this.run(async () => {
      asked.resolve();
      await gate.promise;
    });
    const isHeld = await Promise.race([asked.promise.then(() => true), ticked.then(() => false)]);

    if (isHeld) this.held = { answer: gate.resolve, ticked };
  }

  /** Lets the held tick go on; says whether there was one. */
  async answer({ losingFloor = false } = {}): Promise<boolean> {
    const { held } = this;

    if (!held) return false;
    this.held = null;
    this.floorLost = losingFloor;
    held.answer();
    await held.ticked;

    return true;
  }

  private run(beforeBrief: () => Promise<void>): Promise<void> {
    let turns = 0;

    return runClaimLoop({
      floor: this.client(beforeBrief),
      clusterId: CLUSTER,
      tags: TAGS,
      launcher: this.launcher,
      claimLimit: 1,
      logName: "replay",
      sleep: async () => {},
      // One claim of one event, so that one step of the replay is one claim.
      running: () => turns++ === 0,
      onError: (error) => {
        throw error;
      },
    });
  }

  private client(beforeBrief: () => Promise<void>) {
    return createFloorClient({ url: FLOOR_URL, token: serviceToken(bearerToken()), fetchFn: this.fetchOver(beforeBrief) });
  }

  /** The client's HTTP, put into the floor's own server; a floor that is lost cannot be reached from the second ask of the brief on. */
  private fetchOver(beforeBrief: () => Promise<void>): typeof fetch {
    let asks = 0;

    return async (input, init = {}) => {
      const url = new URL(String(input));

      const isBrief = url.pathname.endsWith("/brief");

      asks += Number(isBrief);
      if (isBrief && asks > 1 && this.floorLost) throw new Error("floor unreachable");
      if (isBrief) await beforeBrief();

      return injected(this.server, url, init);
    };
  }
}

/** A registered cluster is queued news of the definitions, which the model has none of and one claim would take first. */
const isRegistration = (pathname: string) => pathname.startsWith("/clusters/");

function bearerToken(): string {
  const { authorization } = serviceHeaders();

  return authorization!.replace("Bearer ", "");
}

async function injected(server: Server, { pathname, search }: URL, init: RequestInit): Promise<Response> {
  if (isRegistration(pathname)) return new Response(null, { status: NO_CONTENT });
  const answered = await server.inject({ method: init.method!, url: `${pathname}${search}`, headers: init.headers as Record<string, string>, payload: init.body as string | undefined });
  const body = answered.statusCode === NO_CONTENT ? null : answered.payload;

  return new Response(body, { status: answered.statusCode, headers: { "content-type": String(answered.headers["content-type"]) } });
}
