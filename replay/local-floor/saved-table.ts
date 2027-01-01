// A state file with one open run, and the start from it: the file is written by the real save and read by the two calls an embedded floor starts with.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryStores, loadSnapshot, persistMemoryStores, stopRunningAgents, type LineBody, type MemoryStores, type StationBody } from "../../packages/store/src/index.js";
import { afterAll } from "vitest";

type ModelVisit = { stationRun: [run: string, station: string, round: number] };

type Step = "agentStep" | "serviceStep" | "humanStep";

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const STATION_BODIES: Record<Step, StationBody> = {
  agentStep: { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] },
  serviceStep: { kind: "service", outcomes: ["success"], needs: [], produces: [] },
  humanStep: { kind: "human", outcomes: ["success"], needs: [], produces: [] },
};

/** A line of one node for each station, so that every run stands at one visit; each is the model's one line, named with its station. */
const lineNameOf = (step: string) => `replayed-${step}`;
const modelLineOf = (lineId: string) => lineId.split("-")[0]!;

const lineOf = (step: string): LineBody => ({ entry: step, exit: "done", args: {}, nodes: [{ id: step, station: step }, { id: "done" }], edges: [{ from: step, to: "done", on: "success" }] });

type Opened = { run: string; runId: string };

const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

const STUDIO_STOPPED = "Studio stopped";

async function savedFloor(file: string, visits: ModelVisit[]): Promise<Opened[]> {
  const autosave = persistMemoryStores(createMemoryStores(), { file, delayMs: 0 });
  const { stores } = autosave;
  const definitions = stores.definitions();

  await definitions.put("agent_definition", "drafter", AGENT);
  const opened: Opened[] = [];

  for (const { stationRun: [run, step] } of visits) {
    await definitions.put("station", step, STATION_BODIES[step as Step]);
    await definitions.put("line", lineNameOf(step), lineOf(step));
    const started = await stores.runs().start({ lineId: lineNameOf(step), repo: "r", startItems: {} });

    await stores.runs().openVisit(started.run.id, step, 1);
    opened.push({ run, runId: started.run.id });
  }

  await autosave.close();

  return opened;
}

class SavedReplay {
  private stores: MemoryStores | undefined;

  private constructor(
    private readonly file: string,
    private readonly opened: Opened[],
  ) {}

  static async open(folder: string, visits: ModelVisit[]): Promise<SavedReplay> {
    const file = join(folder, "floor-state.json");

    return new SavedReplay(file, await savedFloor(file, visits));
  }

  /** A person cancels a run: on the floor that started, or before one starts, in the file it will start from. */
  async cancel(run: string): Promise<void> {
    const { runId } = this.opened.find((each) => each.run === run)!;

    if (this.stores) {
      await this.stores.runs().cancel(runId, "by hand");

      return;
    }

    const autosave = persistMemoryStores(await this.loaded(), { file: this.file, delayMs: 0 });

    const runs = autosave.stores.runs();

    await runs.cancel(runId, "by hand");
    await autosave.close();
  }

  private async loaded(): Promise<MemoryStores> {
    return createMemoryStores({ state: (await loadSnapshot(this.file)).state });
  }

  async startFromFile(): Promise<void> {
    const stores = await this.loaded();

    await stopRunningAgents(stores);
    this.stores = stores;
  }

  /** Before the start, the facts are those the file holds; after it, those of the floor that started. */
  async read() {
    const stores = this.stores ?? (await this.loaded());
    const held = await Promise.all(this.opened.map(async ({ run, runId }) => ({ run, stored: (await stores.runs().get(runId))!, visits: await stores.runs().visits(runId) })));
    const visits = held.flatMap(({ run, visits: ofRun }) => ofRun.map((visit) => ({ visit, named: { stationRun: [run, visit.nodeId, visit.iteration] } as ModelVisit })));

    return {
      run: held.map(({ run, stored }) => [run, modelLineOf(stored.lineId), stored.outcome === null ? "open" : { settled: stored.outcome }]),
      visit: visits.map(({ visit, named }) => [named, visit.report ? VISIT_STATES[visit.report.outcome]! : "open"]),
      localStopped: visits.filter(({ visit }) => visit.report?.error === STUDIO_STOPPED).map(({ named }) => named),
    };
  }
}

export function savedTable() {
  const folders: string[] = [];
  let replay: SavedReplay;

  const start = async (visit: [ModelVisit, string][]) => {
    const folder = mkdtempSync(join(tmpdir(), "replay-state-"));

    folders.push(folder);
    replay = await SavedReplay.open(folder, visit.map(([named]) => named));
  };

  const startsFromFile = () => replay.startFromFile();
  const cancels = (run: string) => replay.cancel(run);

  return {
    read: () => replay.read(),
    close: () => afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true }))),
    table: { start, "local-floor-starts-from-saved-state": startsFromFile, "person-cancels-run": cancels },
  };
}
