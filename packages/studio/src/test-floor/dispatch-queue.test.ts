import { MAX_EVENT_ATTEMPTS } from "@re-cinq/floor-assembly-lines";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";
import { describe, expect, it } from "vitest";
import { type DispatchQueue, createDispatchQueue } from "./dispatch-queue.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const CLAIM_LIMIT = 10;

const movableClock = () => {
  let now = new Date("2026-12-02T10:00:00Z");

  return {
    clock: () => now,
    moveClock: (millis: number) => {
      now = new Date(now.getTime() + millis);
    },
  };
};

const claimShout = (queue: DispatchQueue) => queue.claim(["station:shout"], CLAIM_LIMIT);

const queueOpenedFor = (
  visitId: string,
  tag: string,
  clock: () => Date = movableClock().clock,
) => {
  const queue = createDispatchQueue(clock);
  queue.open(visitId, tag);

  return queue;
};

const visitIdsOf = (events: ClaimedEvent[]) =>
  events.flatMap(({ payload }) => ("visitId" in payload ? [payload.visitId] : []));

const shoutDispatch = (id: string, attempts: number, name: "station_run.dispatch" | "station_run.abort" = "station_run.dispatch"): ClaimedEvent => ({
  id,
  name,
  tags: ["station:shout"],
  attempts,
  payload: { visitId: "visit-1" },
});

const queueWithFailedDispatch = (failure = { permanent: false }) => {
  const { clock, moveClock } = movableClock();
  const queue = queueOpenedFor("visit-1", "station:shout", clock);
  const [claimed] = claimShout(queue);
  queue.fail(claimed.id, failure);

  return { queue, claimed, moveClock };
};

const dispatchFailedTimes = (count: number) => {
  const failed = queueWithFailedDispatch();
  Array.from({ length: count - 1 }).forEach(() => {
    failed.moveClock(ONE_DAY_MS);
    claimShout(failed.queue);
    failed.queue.fail(failed.claimed.id, { permanent: false });
  });
  failed.moveClock(ONE_DAY_MS);

  return failed;
};

describe("createDispatchQueue", () => {
  it("answers no events to a claim whose tags match no dispatch", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");

    expect(queue.claim(["station:other"], CLAIM_LIMIT)).toEqual([]);
  });

  it("answers a station_run.dispatch with attempts 0 to a claim of its station tag", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");

    expect(claimShout(queue)).toEqual([shoutDispatch(expect.any(String), 0)]);
  });

  it("answers no events to a second claim of a dispatch already claimed", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    claimShout(queue);

    expect(claimShout(queue)).toEqual([]);
  });

  it("answers only the oldest dispatch to a claim with limit 1", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.open("visit-2", "station:shout");

    expect(visitIdsOf(queue.claim(["station:shout"], 1))).toEqual(["visit-1"]);
  });

  it("answers a failed dispatch again with attempts 1 once its backoff has passed", () => {
    const { queue, claimed, moveClock } = queueWithFailedDispatch();
    moveClock(1000);

    expect(claimShout(queue)).toEqual([shoutDispatch(claimed.id, 1)]);
  });

  it("answers no events to a claim 999 ms after a dispatch failed", () => {
    const { queue, moveClock } = queueWithFailedDispatch();
    moveClock(999);

    expect(claimShout(queue)).toEqual([]);
  });

  it("never answers a dispatch failed with permanent true", () => {
    const { queue, moveClock } = queueWithFailedDispatch({ permanent: true });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("keeps a dead dispatch dead when it fails again without permanent", () => {
    const { queue, claimed, moveClock } = queueWithFailedDispatch({ permanent: true });
    queue.fail(claimed.id, { permanent: false });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("keeps attempts 0 on a claimed dispatch after it fails", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    const claimed = claimShout(queue);
    queue.fail(claimed[0].id, { permanent: false });

    expect(claimed).toEqual([shoutDispatch(claimed[0].id, 0)]);
  });

  it("never answers a dispatch after its 8th fail", () => {
    const { queue } = dispatchFailedTimes(MAX_EVENT_ATTEMPTS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("answers a dispatch again with attempts 7 after its 7th fail", () => {
    const { queue, claimed } = dispatchFailedTimes(MAX_EVENT_ATTEMPTS - 1);

    expect(claimShout(queue)).toEqual([shoutDispatch(claimed.id, MAX_EVENT_ATTEMPTS - 1)]);
  });

  it("never answers an acked dispatch, even after it fails", () => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    const [claimed] = claimShout(queue);
    queue.ack(claimed.id);
    queue.fail(claimed.id, { permanent: false });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("never answers a dispatch acked twice, even after it fails and a day passes", () => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    const [claimed] = claimShout(queue);
    queue.ack(claimed.id);
    queue.ack(claimed.id);
    queue.fail(claimed.id, { permanent: false });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it.each<{ outcome: string; touch: (queue: DispatchQueue) => void }>([
    { outcome: "is acked", touch: (queue) => queue.ack("no-such-event") },
    { outcome: "fails", touch: (queue) => queue.fail("no-such-event", { permanent: true }) },
  ])("leaves the queue unchanged when an id it never gave $outcome", ({ touch }) => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    touch(queue);

    expect(claimShout(queue)).toEqual([shoutDispatch(expect.any(String), 0)]);
  });

  it("answers no events to a claim with no tags", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");

    expect(queue.claim([], CLAIM_LIMIT)).toEqual([]);
  });

  it("answers only a station_run.abort once a visit with an unclaimed dispatch ends", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });

  it("answers a station_run.abort once a visit whose dispatch was claimed ends", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    claimShout(queue);
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });

  it("answers a station_run.abort once a visit whose dispatch was acked ends", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    const [claimed] = claimShout(queue);
    queue.ack(claimed.id);
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });

  it("answers one station_run.abort when a visit ends twice", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.end("visit-1");
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });

  it("leaves another visit's dispatch alone when a visit ends", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.open("visit-2", "station:shout");
    queue.end("visit-1");

    expect(claimShout(queue).map(({ name, payload }) => ({ name, payload }))).toEqual([
      { name: "station_run.dispatch", payload: { visitId: "visit-2" } },
      { name: "station_run.abort", payload: { visitId: "visit-1" } },
    ]);
  });

  it("queues nothing when a visit with no dispatch ends", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.end("visit-9");

    expect(claimShout(queue)).toEqual([shoutDispatch(expect.any(String), 0)]);
  });

  it("answers a failed station_run.abort again with attempts 1 once its backoff has passed", () => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    queue.end("visit-1");
    const abort = claimShout(queue).find(({ name }) => name === "station_run.abort");
    queue.fail(abort?.id ?? "", { permanent: false });
    moveClock(1000);

    expect(claimShout(queue)).toEqual([shoutDispatch(abort?.id ?? "", 1, "station_run.abort")]);
  });

  it("answers one station_run.abort once a visit whose dispatch failed with permanent true ends", () => {
    const { queue } = queueWithFailedDispatch({ permanent: true });
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });
});
