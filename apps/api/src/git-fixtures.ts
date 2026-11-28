// A line whose one station writes to the repository the run was started on, for the tests of the git credential broker.
import type { LineBody, StationBody } from "@floor/store";
import type { Deps } from "./deps.js";
import type { FloorLoop } from "./engine/loop.js";

const FIX_LINE: LineBody = {
  entry: "fix",
  exit: "done",
  args: { repo: { kind: "git" } },
  nodes: [{ id: "fix", station: "fixer" }, { id: "done" }],
  edges: [{ from: "fix", to: "done", on: "success" }],
};

const FIXER: StationBody = { kind: "agent", agentDefinition: "fixer", outcomes: ["success"], needs: [{ name: "repo", kind: "git", access: "write" }], produces: [] };

const FIXER_SETTINGS = { settings: { model: "claude-sonnet-5", prompt: "Fix it.", image: "img:1", timeoutMinutes: 20 } };

const EVERY_MIDNIGHT = "0 0 * * *";

/** The same line, started by a tick of the schedule `schedule` instead of a service; returns the open visit's id. */
export async function fixDispatchedBySchedule(floor: { deps: Deps; loop: FloorLoop }, repo: string, schedule: string): Promise<string> {
  const { definitions, runs, schedules } = floor.deps;
  const line: LineBody = { ...FIX_LINE, start: { on: [`schedule.${schedule}.tick`], args: { repo: "{repo}@main" } } };

  await Promise.all([definitions.put("line", "scheduled-fix", line), definitions.put("station", "fixer", FIXER), definitions.put("agent_definition", "fixer", FIXER_SETTINGS)]);
  await schedules.put(schedule, { cron: EVERY_MIDNIGHT, payload: { repo } });
  await schedules.trigger(schedule);
  await floor.loop.pass();
  const { items: started } = await runs.list({ lineId: "scheduled-fix" }, { limit: 1 });
  const visits = await runs.visits(started[0]!.id);

  return visits[0]!.id;
}

/** Starts a run on `repo`, as `github.com/owner/name`, and returns its one open visit's id. */
export async function fixDispatched(floor: { deps: Deps; loop: FloorLoop }, repo: string): Promise<string> {
  const { definitions, runs } = floor.deps;

  await Promise.all([definitions.put("line", "fix", FIX_LINE), definitions.put("station", "fixer", FIXER), definitions.put("agent_definition", "fixer", FIXER_SETTINGS)]);
  const { run } = await runs.start({ lineId: "fix", repo, startItems: { repo: { kind: "git", ref: `${repo}@main`, by: "start" } } });

  await floor.loop.pass();
  const visits = await runs.visits(run.id);

  return visits[0]!.id;
}
