// What the catalog and the run store hold of the stored line, its versions and the one run, said as the facts of the model.
import { repoLineId, type DefinitionRow, type LineBody, type Run } from "@floor/store";
import type { ReplayedFloor } from "../blobs/floor.js";

export const LINE_ID = "stored";
export const WIDGETS = "github.com/re-cinq/widgets";
export const OPENED = "github.pull_request.opened";

export type BodyName = "first" | "second" | "forWidgets";

const bodyWith = (exit: string, start?: LineBody["start"]): LineBody => ({
  entry: "first",
  exit,
  start,
  args: { ticket: { kind: "value", subject: true } },
  nodes: [{ id: "first", station: "first" }, { id: exit }],
  edges: [{ from: "first", to: exit, on: "success" }],
});

const STARTED_BY_EVENT = { on: [OPENED], args: { ticket: "{ticket}" } };

export const BODIES: Record<BodyName, LineBody> = {
  first: bodyWith("done", STARTED_BY_EVENT),
  second: bodyWith("shipped"),
  forWidgets: bodyWith("widgets-done", STARTED_BY_EVENT),
};

export const nameOf = ({ exit }: LineBody) => Object.entries(BODIES).find(([, body]) => body.exit === exit)![0];

const SCOPES = [
  { scope: "floorWide", kind: "line", id: LINE_ID },
  { scope: { ownOf: "widgets" }, kind: "repo_line", id: repoLineId(LINE_ID, WIDGETS) },
] as const;

type Scope = (typeof SCOPES)[number];

export async function factsOf(floor: ReplayedFloor) {
  const [scopes, runs] = await Promise.all([Promise.all(SCOPES.map((scope) => scopeFacts(floor, scope))), runFacts(floor)]);

  return {
    ...runs,
    lineVersionStored: scopes.flatMap((held) => held.stored),
    lineLatest: scopes.flatMap((held) => held.latest),
    lineArchived: scopes.flatMap((held) => held.archived),
    lineVersionRetired: scopes.flatMap((held) => held.retired),
  };
}

async function scopeFacts(floor: ReplayedFloor, held: Scope) {
  const { scope, kind, id } = held;
  const { definitions } = floor.deps;
  const [versions, latest] = await Promise.all([versionsOf(floor, held), definitions.latest<LineBody>(kind, id)]);
  const hashed = ({ body }: DefinitionRow<LineBody>) => [scope, { hashOf: nameOf(body) }];
  // Archiving the line again leaves a retired version the older date it was archived at.
  const retired = versions.filter(({ archivedAt }) => archivedAt && (latest || archivedAt < versions[0]!.archivedAt!));

  return {
    stored: versions.map(hashed),
    latest: [latest ?? versions[0]!].map(hashed),
    archived: latest ? [] : [scope],
    retired: retired.map(hashed),
  };
}

const stateOf = ({ outcome }: Run) => (outcome === null ? "open" : { settled: outcome });

async function runFacts(floor: ReplayedFloor) {
  const [runs, versions] = await Promise.all([listedRuns(floor), allVersions(floor)]);
  const versionOf = ({ lineHash }: Run) => ({ hashOf: nameOf(versions.find((version) => version.hash === lineHash)!.body) });
  const named = runs.map((run, index) => ({ name: index === 0 ? "one" : "unexpected", run }));

  return {
    run: named.map(({ name, run }) => [name, run.lineId, stateOf(run)]),
    runRepo: named.map(({ name, run }) => [name, run.repo === WIDGETS ? "widgets" : run.repo]),
    runAbout: named.map(({ name }) => [name, "one"]),
    runVersion: named.map(({ name, run }) => [name, versionOf(run)]),
    idleRun: runs.length === 0 ? ["one"] : [],
  };
}

export async function listedRuns({ deps }: ReplayedFloor): Promise<Run[]> {
  const { runs } = deps;
  const listed = await runs.list({}, { limit: 10 });

  return listed.items;
}

export async function allVersions(floor: ReplayedFloor): Promise<DefinitionRow<LineBody>[]> {
  const versions = await Promise.all(SCOPES.map((scope) => versionsOf(floor, scope)));

  return versions.flat();
}

export function versionsOf({ deps }: ReplayedFloor, { kind, id }: Scope): Promise<DefinitionRow<LineBody>[]> {
  const { definitions } = deps;

  return definitions.versions<LineBody>(kind, id);
}
