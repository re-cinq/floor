// From each rule of queue.maude to the step of the replay that does it. Every replay starts on a queue of its own. events-lease-is-lost has no step: the queue holds no lease.
import type { QueueBackend } from "../event-queues.js";
import { QueueReplay, type Standing } from "./queue-replay.js";

export function queueTable(backend: QueueBackend) {
  let replay: QueueReplay;

  const start = async (queuedEvent: [string, Standing][], lateCallOnSettledLeft: boolean[]) => {
    const [key, standing] = queuedEvent[0]!;

    replay = await QueueReplay.open(backend, { key, standing, lateCallLeft: lateCallOnSettledLeft.length > 0 });
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

/** Rules that are one call of the queue share one function, so that testModel knows a call one of them allows is not forbidden by another. */
function stepsOn(replay: () => QueueReplay) {
  const claim = () => replay().claim();
  const ack = () => replay().ack();
  const failHandling = () => replay().failHandling();
  const refuse = () => replay().refuse();
  const crash = () => replay().crash();
  const callLate = () => replay().callLate();

  return {
    "events-loop-claims-event": claim,
    "events-loop-reclaims-stale-claim": claim,
    "events-loop-acks-handled-event": ack,
    "events-loop-acks-unhandled-event": ack,
    "events-handling-fails": failHandling,
    "events-store-refuses-event": refuse,
    "events-loop-crashes-on-claim": crash,
    "events-late-call-changes-nothing": callLate,
  };
}
