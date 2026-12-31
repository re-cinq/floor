// The two runs a store replay opens, each with one open visit of a station whose needs are the files it was given.
import type { LineBody, StationBody } from "@floor/store";
import type { Deps } from "../../apps/api/src/deps.js";
import type { ModelRun } from "./facts.js";

export interface GivenFile {
  name: string;
  ref: string;
}

export async function openVisits(deps: Deps, given: Record<ModelRun, GivenFile[]>): Promise<Record<ModelRun, string>> {
  return { one: await openVisit(deps, "one", given.one), two: await openVisit(deps, "two", given.two) };
}

async function openVisit(deps: Deps, run: ModelRun, files: GivenFile[]): Promise<string> {
  const station: StationBody = { kind: "service", outcomes: ["success"], needs: files.map(({ name }) => ({ name, kind: "file" })), produces: [] };
  const line: LineBody = { entry: "work", exit: "done", args: {}, nodes: [{ id: "work", station: run }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] };

  await deps.definitions.put("station", run, station);
  await deps.definitions.put("line", run, line);
  const startItems = Object.fromEntries(files.map(({ name, ref }) => [name, { kind: "file" as const, ref, by: "start" }]));
  const { run: started } = await deps.runs.start({ lineId: run, repo: run, startItems });
  const { visit } = await deps.runs.openVisit(started.id, "work", 1);

  return visit.id;
}
