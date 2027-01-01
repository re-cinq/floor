// From each rule of aborts.maude to the step of the replay that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../blobs/floor.js";
import { AbortsReplay } from "./aborts-replay.js";
import type { Visit, Worker } from "./aborts-world.js";

const isCancelled = ({ settled }: { settled: string }) => settled === "cancelled";

export function abortsTable(backend: FloorBackend) {
  let replay: AbortsReplay;

  const start = async (visit: [Visit, string][], agentMadeBy: [Visit, Worker][], localCommand: [Visit, number][], run: [string, string, { settled: string }][]) => {
    const given = { visit: visit[0]![0], maker: agentMadeBy[0]?.[1], command: localCommand.length > 0, cancelled: isCancelled(run[0]![2]) };

    replay = await AbortsReplay.open(backend, given);
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => AbortsReplay) {
  // The local agents' claim of an abort is the step of local-agents-abort, which ends a command and deletes no Agent, so the cluster agents' rules do not make it a second time.
  const letGo = (visit: Visit, worker: Worker) => (worker === "localAgents" ? undefined : replay().letGo(worker));
  const failBack = (visit: Visit, worker: Worker) => (worker === "localAgents" ? undefined : replay().failBack(worker));
  const endCommand = () => replay().endCommand();

  return { "abort-cluster-agent-lets-go": letGo, "abort-is-failed-back": failBack, "local-agents-abort": endCommand };
}
