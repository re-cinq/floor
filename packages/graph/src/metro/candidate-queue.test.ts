import { describe, expect, it } from "vitest";
import { createCandidateQueue } from "./candidate-queue";

interface Push { key: number; start: number; cost: number; total: number }

function keysPoppedAfter(pushes: Push[]): number[] {
  const queue = createCandidateQueue();
  pushes.forEach(({ key, start, cost, total }) => queue.pushState(key, start, cost, total));

  const keys: number[] = [];
  for (let next = queue.pop(); next; next = queue.pop()) keys.push(next.key);

  return keys;
}

describe("candidate queue", () => {
  it("pops the lowest total first", () => {
    const pushes = [
      { key: 1, start: 0, cost: 0, total: 30 },
      { key: 2, start: 0, cost: 0, total: 10 },
      { key: 3, start: 0, cost: 0, total: 20 },
    ];

    expect(keysPoppedAfter(pushes)).toEqual([2, 3, 1]);
  });

  it("pops the lower cost first when totals are equal", () => {
    const pushes = [
      { key: 1, start: 0, cost: 8, total: 10 },
      { key: 2, start: 0, cost: 2, total: 10 },
      { key: 3, start: 0, cost: 5, total: 10 },
    ];

    expect(keysPoppedAfter(pushes)).toEqual([2, 3, 1]);
  });

  it("pops the earlier start first when totals and costs are equal", () => {
    const pushes = [
      { key: 1, start: 7, cost: 4, total: 10 },
      { key: 2, start: 1, cost: 4, total: 10 },
      { key: 3, start: 3, cost: 4, total: 10 },
    ];

    expect(keysPoppedAfter(pushes)).toEqual([2, 3, 1]);
  });

  it("pops in push order when total, cost and start are all equal", () => {
    const pushes = [9, 4, 7, 1, 8].map((key) => ({ key, start: 2, cost: 4, total: 10 }));

    expect(keysPoppedAfter(pushes)).toEqual([9, 4, 7, 1, 8]);
  });

  it("ranks an arrival of cost 5 by total 5, before a state of total 6", () => {
    const queue = createCandidateQueue();
    queue.pushState(1, 0, 0, 6);
    queue.pushArrival(2, 0, 5);

    expect(queue.pop()).toEqual({ key: 2, start: 0, cost: 5, isArrival: true });
  });

  it("pops undefined when empty", () => {
    expect(createCandidateQueue().pop()).toBeUndefined();
  });

  it("pops undefined after the last candidate left", () => {
    const queue = createCandidateQueue();
    queue.pushState(1, 0, 0, 1);
    queue.pop();

    expect(queue.pop()).toBeUndefined();
  });

  it("returns every one of 9000 candidates, ascending, past the first capacity of 8192", () => {
    const count = 9000;
    const pushes = Array.from({ length: count }, (unused, index) => ({ key: count - index, start: 0, cost: 0, total: count - index }));
    const keys = keysPoppedAfter(pushes);

    expect({ count: keys.length, ascending: keys.every((key, index) => index === 0 || keys[index - 1] < key) }).toEqual({ count, ascending: true });
  });

  it("reuses one object for every pop", () => {
    const queue = createCandidateQueue();
    queue.pushState(1, 0, 0, 1);
    queue.pushState(2, 0, 0, 2);

    expect(queue.pop()).toBe(queue.pop());
  });
});
