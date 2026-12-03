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

const claimedShout = (claimedBy: string) => ({
  tag: "station:shout",
  claimedAt: "2026-12-02T10:00:00.000Z",
  claimedBy,
});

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

const queueWithFailedDispatch = (failure = { permanent: false, error: "boom" }) => {
  const { clock, moveClock } = movableClock();
  const queue = queueOpenedFor("visit-1", "station:shout", clock);
  const [claimed] = claimShout(queue);
  queue.fail(claimed.id, failure);

  return { queue, claimed, moveClock };
};

const dispatchFailedTimes = (count: number, error = "boom") => {
  const failed = queueWithFailedDispatch({ permanent: false, error });
  Array.from({ length: count - 1 }).forEach(() => {
    failed.moveClock(ONE_DAY_MS);
    claimShout(failed.queue);
    failed.queue.fail(failed.claimed.id, { permanent: false, error });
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
    const { queue, moveClock } = queueWithFailedDispatch({ permanent: true, error: "boom" });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("keeps a dead dispatch dead when it fails again without permanent", () => {
    const { queue, claimed, moveClock } = queueWithFailedDispatch({ permanent: true, error: "boom" });
    queue.fail(claimed.id, { permanent: false, error: "boom" });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it("keeps attempts 0 on a claimed dispatch after it fails", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    const claimed = claimShout(queue);
    queue.fail(claimed[0].id, { permanent: false, error: "boom" });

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

  it.each([
    { acks: 1, description: "an acked dispatch, even after it fails" },
    { acks: 2, description: "a dispatch acked twice, even after it fails and a day passes" },
  ])("never answers $description", ({ acks }) => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    const [claimed] = claimShout(queue);
    Array.from({ length: acks }).forEach(() => queue.ack(claimed.id));
    queue.fail(claimed.id, { permanent: false, error: "boom" });
    moveClock(ONE_DAY_MS);

    expect(claimShout(queue)).toEqual([]);
  });

  it.each<{ outcome: string; touch: (queue: DispatchQueue) => void }>([
    { outcome: "is acked", touch: (queue) => queue.ack("no-such-event") },
    { outcome: "fails", touch: (queue) => queue.fail("no-such-event", { permanent: true, error: "boom" }) },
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
    queue.fail(abort?.id ?? "", { permanent: false, error: "boom" });
    moveClock(1000);

    expect(claimShout(queue)).toEqual([shoutDispatch(abort?.id ?? "", 1, "station_run.abort")]);
  });

  it("answers one station_run.abort once a visit whose dispatch failed with permanent true ends", () => {
    const { queue } = queueWithFailedDispatch({ permanent: true, error: "boom" });
    queue.end("visit-1");

    expect(claimShout(queue)).toEqual([
      shoutDispatch(expect.any(String), 0, "station_run.abort"),
    ]);
  });

  it("answers undefined to dispatchOf a floor visit id the queue never opened", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");

    expect(queue.dispatchOf("visit-9")).toBeUndefined();
  });

  it("answers only the tag to dispatchOf an opened visit nobody claimed", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");

    expect(queue.dispatchOf("visit-1")).toEqual({ tag: "station:shout" });
  });

  it("answers the tag, claim time and claimant to dispatchOf a visit claimed by worker-7", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.claim(["station:shout"], 1, "worker-7");

    expect(queue.dispatchOf("visit-1")).toEqual(claimedShout("worker-7"));
  });

  it("answers the tag and claim time to dispatchOf a visit claimed with no claimant", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.claim(["station:shout"], 1);

    expect(queue.dispatchOf("visit-1")).toEqual({
      tag: "station:shout",
      claimedAt: "2026-12-02T10:00:00.000Z",
    });
  });

  it("keeps worker-7 as claimant when worker-8 claims the same tags a second time", () => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    queue.claim(["station:shout"], 1, "worker-7");
    moveClock(1000);

    expect({
      handedOut: queue.claim(["station:shout"], 1, "worker-8"),
      status: queue.dispatchOf("visit-1"),
    }).toEqual({
      handedOut: [],
      status: claimedShout("worker-7"),
    });
  });

  it("answers undefined to dispatchOf a visit that ended and whose abort a worker claimed", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.end("visit-1");
    const claimedNames = queue.claim(["station:shout"], 1, "worker-7").map(({ name }) => name);

    expect({ claimedNames, status: queue.dispatchOf("visit-1") }).toEqual({
      claimedNames: ["station_run.abort"],
      status: undefined,
    });
  });

  it("answers undefined to dispatchOf a visit claimed by worker-7 and then ended", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.claim(["station:shout"], 1, "worker-7");
    queue.end("visit-1");

    expect(queue.dispatchOf("visit-1")).toBeUndefined();
  });

  it("answers the tag alone to dispatchOf a visit whose claim failed, then the new claimant once worker-8 claims it", () => {
    const { clock, moveClock } = movableClock();
    const queue = queueOpenedFor("visit-1", "station:shout", clock);
    const [claimed] = queue.claim(["station:shout"], 1, "worker-7");
    queue.fail(claimed.id, { permanent: false, error: "boom" });
    const afterFail = queue.dispatchOf("visit-1");
    moveClock(1000);
    queue.claim(["station:shout"], 1, "worker-8");

    expect({ afterFail, afterReclaim: queue.dispatchOf("visit-1") }).toEqual({
      afterFail: { tag: "station:shout" },
      afterReclaim: {
        tag: "station:shout",
        claimedAt: "2026-12-02T10:00:01.000Z",
        claimedBy: "worker-8",
      },
    });
  });

  it("answers the tag and gaveUp bad config to dispatchOf a visit claimed by worker-7 then failed for good", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    const [claimed] = queue.claim(["station:shout"], 1, "worker-7");
    queue.fail(claimed.id, { permanent: true, error: "bad config" });

    expect(queue.dispatchOf("visit-1")).toEqual({ tag: "station:shout", gaveUp: "bad config" });
  });

  it("answers the tag and gaveUp timed out to dispatchOf a visit whose fail reached the attempt limit", () => {
    const { queue } = dispatchFailedTimes(MAX_EVENT_ATTEMPTS, "timed out");

    expect(queue.dispatchOf("visit-1")).toEqual({ tag: "station:shout", gaveUp: "timed out" });
  });

  it("keeps the tag, claim time and worker-7 on dispatchOf a visit claimed by worker-7 then acked", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    const [claimed] = queue.claim(["station:shout"], 1, "worker-7");
    queue.ack(claimed.id);

    expect(queue.dispatchOf("visit-1")).toEqual(claimedShout("worker-7"));
  });

  it("keeps only the tag on dispatchOf a station:b visit when a worker claims station:a", () => {
    const queue = queueOpenedFor("visit-a", "station:a");
    queue.open("visit-b", "station:b");
    queue.claim(["station:a"], CLAIM_LIMIT, "worker-7");

    expect(queue.dispatchOf("visit-b")).toEqual({ tag: "station:b" });
  });

  it("answers each visit its own claimant when worker-7 and worker-8 claim one dispatch each", () => {
    const queue = queueOpenedFor("visit-1", "station:shout");
    queue.open("visit-2", "station:shout");
    queue.claim(["station:shout"], 1, "worker-7");
    queue.claim(["station:shout"], 1, "worker-8");

    expect({ first: queue.dispatchOf("visit-1"), second: queue.dispatchOf("visit-2") }).toEqual({
      first: claimedShout("worker-7"),
      second: claimedShout("worker-8"),
    });
  });
});
