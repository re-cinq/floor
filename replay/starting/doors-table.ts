// From each rule that fires in doors.maude to the step of the replay that does it. A start that begins a run, joins one or is refused is one call.
import type { FloorBackend } from "../floor.js";
import { DoorsReplay, type Asked } from "./doors-replay.js";
import type { Ask, Door } from "./doors-lines.js";

const NOW = new Date("2026-01-01T00:00:00Z");

type Held = [string, string, "open" | { settled: string }];

export function doorsTable(backend: FloorBackend) {
  let replay: DoorsReplay;

  const start = async (startAsked: Asked[], idleRun: string[], run: Held[], startsOnSettling: string[]) => {
    replay = await DoorsReplay.open(await backend.empty(() => NOW), startAsked, idleRun);
    const [held] = run;

    if (run.length === 0) return;
    const [name, , state] = held;

    await (state === "open" ? replay.beginOpen(name) : replay.beginSettled(name, startsOnSettling));
  };

  const ask = (door: Door, ask: Ask) => replay.ask(door, ask);
  const handleSettling = () => replay.handleSettling();
  const cancel = (run: string) => replay.cancel(run);

  return {
    read: () => replay.read(),
    table: {
      start,
      "starting-start-begins-run": ask,
      "starting-start-joins-open-run": ask,
      "starting-start-is-refused": ask,
      "starting-line-starts-on-settling": handleSettling,
      "person-cancels-run": cancel,
    },
  };
}
