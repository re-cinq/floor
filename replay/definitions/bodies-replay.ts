// A body posted over the route or reported by a cluster, and what the catalog and the cluster's holding keep of it, said as the facts of the model. Each replay has one body, posted or reported once.
import { isDeepStrictEqual } from "node:util";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { POSTED_BODIES } from "./bodies.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const WRITER = "writer";
const CLUSTER = "east";
const REFUSED = 400;

/** Whether a stored version keeps the settings the body states, every key of them. */
async function keeps({ definitions }: ReplayedFloor, body: string): Promise<boolean> {
  const versions = await definitions.versions<{ settings: unknown }>("agent_definition", WRITER);
  const { settings } = POSTED_BODIES[body] as { settings: unknown };

  return versions.some((version) => isDeepStrictEqual(version.body.settings, settings));
}

export class BodyReplay {
  private refused: string[] = [];
  private waiting: string[];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly body: string,
  ) {
    this.waiting = [body];
  }

  static async open(backend: FloorBackend, body: string): Promise<BodyReplay> {
    const floor = await backend.empty(() => NOW);

    await call(floor, { method: "PUT", url: `/clusters/${CLUSTER}`, payload: { tags: ["kind:agent"] } });

    return new BodyReplay(floor, body);
  }

  async post(): Promise<void> {
    const { statusCode } = await call(this.floor, { method: "POST", url: "/agent-definitions", payload: { id: WRITER, ...POSTED_BODIES[this.body] } });

    if (statusCode === REFUSED) this.refused = [this.body];
    this.waiting = [];
  }

  async report(): Promise<void> {
    const payload = { name: "agent_definition.reported", payload: { clusterId: CLUSTER, definitionId: WRITER, body: POSTED_BODIES[this.body] } };

    await call(this.floor, { method: "POST", url: "/events", payload });
    await this.floor.loop.pass();
    this.waiting = [];
  }

  async readPosted() {
    return { definitionPosted: this.waiting, definitionAccepted: await this.accepted(), definitionRefused: this.refused };
  }

  async readReported() {
    const [accepted, held] = await Promise.all([this.accepted(), this.floor.clusters.holdings(WRITER)]);

    return { definitionReported: this.waiting, definitionAccepted: accepted, definitionNotAdopted: held.length > 0 && accepted.length === 0 ? [this.body] : [] };
  }

  private async accepted(): Promise<string[]> {
    return (await keeps(this.floor, this.body)) ? [this.body] : [];
  }
}
