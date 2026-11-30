// A line whose one station writes to the repository the run was started on, for the tests of the git credential broker.
import type { Server } from "@hapi/hapi";
import type { LineBody, StationBody } from "@floor/store";
import type { Deps } from "./deps.js";
import type { FloorLoop } from "./engine/loop.js";
import { SERVICE_STATION, WORK_LINE } from "./test-fixtures.js";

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

/** A run that a tick of the schedule `schedule` started, at a service station; returns the open visit's id. */
export async function workDispatchedBySchedule(floor: { deps: Deps; loop: FloorLoop }, schedule: string): Promise<string> {
  const { definitions, runs, schedules } = floor.deps;

  await Promise.all([definitions.put("line", "scheduled-work", { ...WORK_LINE, start: { on: [`schedule.${schedule}.tick`], args: {} } }), definitions.put("station", "work", SERVICE_STATION)]);
  await schedules.put(schedule, { cron: EVERY_MIDNIGHT, payload: {} });
  await schedules.trigger(schedule);
  await floor.loop.pass();
  const { items: started } = await runs.list({ lineId: "scheduled-work" }, { limit: 1 });
  const visits = await runs.visits(started[0]!.id);

  return visits[0]!.id;
}

/** The fix line started over HTTP with a visit's own token, the way a station of another run starts one; returns the new run's open visit's id. */
export async function fixStartedByVisit(floor: { deps: Deps; loop: FloorLoop; server: Server }, starting: { repo: string; token: string }): Promise<string> {
  const { definitions, runs } = floor.deps;

  await Promise.all([definitions.put("line", "fix", FIX_LINE), definitions.put("station", "fixer", FIXER), definitions.put("agent_definition", "fixer", FIXER_SETTINGS)]);
  const started = await floor.server.inject({
    method: "POST",
    url: "/assembly-lines/fix/start",
    headers: { authorization: `Bearer ${starting.token}` },
    payload: { repo: starting.repo, startItems: { repo: { kind: "git", ref: `${starting.repo}@main`, by: "start" } } },
  });
  const { run } = started.result as { run: { id: string } };

  await floor.loop.pass();
  const visits = await runs.visits(run.id);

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
