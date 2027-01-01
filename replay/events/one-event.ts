// The loop's own dispatcher, given the events of one name alone, so that a replay handles the event its step speaks of and leaves the rest queued.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import type { ReplayedFloor } from "../floor.js";

const LOOP = "the-loop";

export interface Delivery {
  name: string;
  /** The process dies before the ack, so the event stays claimed. */
  ackLost?: boolean;
  /** Where the event's lines are started, when not at the floor's own. */
  outside?: ReplayedFloor["outside"];
}

export async function deliver(floor: ReplayedFloor, { name, ackLost = false, outside = floor.outside }: Delivery): Promise<number> {
  const { runs, events, schedules, clusters } = floor;
  const claimExcept: typeof events.claimExcept = (input) => events.claim({ names: [name], limit: input.limit, claimedBy: input.claimedBy });
  const dropped: typeof events.ack = async () => {};
  const narrowed = Object.create(events, { claimExcept: { value: claimExcept }, ...(ackLost && { ack: { value: dropped } }) }) as typeof events;

  return new Dispatcher({ runs, events: narrowed, outside, schedules, clusters, claimedBy: LOOP }).tick();
}
