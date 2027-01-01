// The puts of a line and of a repository's own version over their routes, and what the catalog holds said as the facts of the model.
import type { DefinitionRow, LineBody } from "@floor/store";
import { BODIES, LINE_ID, WIDGETS, nameOf, type BodyName } from "../definitions/archived-starts-facts.js";
import { repoLineId } from "../../packages/store/src/repo-name.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type Scope = "floorWide" | { ownOf: "widgets" };
export type Draft = [Scope, BodyName];

export interface Given {
  lineVersionStored: [Scope, { hashOf: BodyName }][];
  lineDraft: Draft[];
  linePutAgainLeft: Scope[];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const ANSWERED = 200;
const CONFLICT = 409;

const SCOPES = [
  { scope: "floorWide" as Scope, kind: "line" as const, id: LINE_ID, url: `/assembly-lines/${LINE_ID}` },
  { scope: { ownOf: "widgets" } as Scope, kind: "repo_line" as const, id: repoLineId(LINE_ID, WIDGETS), url: `/assembly-lines/${LINE_ID}/repos/${encodeURIComponent(WIDGETS)}` },
];

export class PutsReplay {
  private refused: string[] = [];
  private putAgainLeft: Scope[];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly given: Given,
  ) {
    this.putAgainLeft = given.linePutAgainLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<PutsReplay> {
    const floor = await backend.empty(() => NOW);
    const { definitions } = floor;

    await definitions.put("station", "first", { kind: "service", outcomes: ["success"], needs: [], produces: [] });
    for (const [, { hashOf }] of given.lineVersionStored) await definitions.put("line", LINE_ID, BODIES[hashOf]);

    return new PutsReplay(floor, given);
  }

  async putFloorWide(body: BodyName): Promise<void> {
    await this.put("floorWide", body);
  }

  /** Only a content somebody waits to put: a request that holds a nested term, ownOf(widgets), is not one testModel knows from the requests. */
  async putOwn(body: BodyName): Promise<void> {
    if (!this.given.lineDraft.some(([scope, drafted]) => scope !== "floorWide" && drafted === body)) return;
    const { statusCode } = await this.put({ ownOf: "widgets" }, body);

    if (statusCode === CONFLICT) this.refused = ["widgets"];
  }

  /** The put of older content is made once: its answer says a version became the latest. */
  async putOlder(scope: Scope, body: BodyName): Promise<void> {
    const { statusCode, result } = await this.put(scope, body);

    if (statusCode === ANSWERED && (result as { created: boolean }).created) this.putAgainLeft = [];
  }

  async putAgain(scope: Scope, body: BodyName): Promise<void> {
    await this.put(scope, body);
  }

  async read() {
    const held = await Promise.all(SCOPES.map((each) => this.scopeFacts(each)));

    return {
      lineVersionStored: held.flatMap(({ stored }) => stored),
      lineLatest: held.flatMap(({ latest }) => latest),
      lineOwnPutRefused: this.refused,
      lineDraft: this.given.lineDraft,
      linePutAgainLeft: this.putAgainLeft,
    };
  }

  private async scopeFacts({ scope, kind, id }: (typeof SCOPES)[number]) {
    const { definitions } = this.floor;
    const [versions, newest] = await Promise.all([definitions.versions<LineBody>(kind, id), definitions.latest<LineBody>(kind, id)]);
    const hashed = ({ body }: DefinitionRow<LineBody>) => [scope, { hashOf: nameOf(body) }];

    return { stored: versions.map(hashed), latest: newest ? [hashed(newest)] : [] };
  }

  private put(scope: Scope, body: BodyName) {
    const { url } = SCOPES[scope === "floorWide" ? 0 : 1]!;

    return call(this.floor, { method: "PUT", url, payload: BODIES[body] });
  }
}
