// From each rule that fires in subjects.maude to the step of the replay that does it. A start that begins a run and one that joins it are one call.
import type { FloorBackend } from "../blobs/floor.js";
import { SubjectsReplay, type Callers, type Given } from "./subjects-replay.js";

export function subjectsTable(backend: FloorBackend, callers: Callers) {
  let replay: SubjectsReplay;

  const start = async (run: Given["run"], idleRun: Given["idleRun"], startArrived: Given["startArrived"], respelledStart: Given["respelledStart"]) => {
    replay = await SubjectsReplay.open(backend, callers, { run, idleRun, startArrived, respelledStart });
  };

  const startOnSubject = (key: string) => replay.startOnSubject(key);
  const startRespelled = (key: string) => replay.startRespelled(key);
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "start-begins-run": startOnSubject,
      "start-joins-open-run": startOnSubject,
      "respelled-start-joins-open-run": startRespelled,
      "person-cancels-run": cancel,
    },
  };
}
