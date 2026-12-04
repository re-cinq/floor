// The queue of the grid search: states waiting their turn, cheapest first, kept in typed arrays so that a search of millions of pops allocates nothing per state.

/** A state waiting its turn: its key, the position of the start it came from, the cost so far and whether it is a goal state already carrying its goal's cost. */
export interface Candidate { key: number; start: number; cost: number; isArrival: boolean }

/** What decides who leaves first: the least possible total cost, then the cost so far, then the earlier start, then the earlier push. */
export interface CandidateQueue {
  /** Queues a state with the least that a route through it can cost in all. */
  pushState: (key: number, start: number, cost: number, lowestTotal: number) => void;
  /** Queues a goal state whose cost already holds its goal's cost, which is then also the least it can cost in all. */
  pushArrival: (key: number, start: number, cost: number) => void;
  /** The candidate that leaves first, nothing when the queue is empty; the object is reused, so it holds only until the next pop. */
  pop: () => Candidate | undefined;
}

/** What the queue has taken in, one slot per push, in the order of the pushes. */
interface Slots { keys: Int32Array; starts: Int32Array; costs: Float64Array; arrivals: Uint8Array; count: number }

/** The slots of the pushes, ranked: the numbers of the slots in a four-way heap, each next to a copy of its total so that most comparisons read one array. */
interface Heap { slots: Slots; order: Int32Array; totals: Float64Array; size: number }

const FIRST_CAPACITY = 8192;

/** An empty queue. */
export function createCandidateQueue(): CandidateQueue {
  const heap: Heap = { slots: slotsOf(FIRST_CAPACITY), order: new Int32Array(FIRST_CAPACITY), totals: new Float64Array(FIRST_CAPACITY), size: 0 };
  const popped: Candidate = { key: 0, start: 0, cost: 0, isArrival: false };

  return {
    pushState: (key, start, cost, lowestTotal) => push(heap, { key, start, cost, lowestTotal, isArrival: 0 }),
    pushArrival: (key, start, cost) => push(heap, { key, start, cost, lowestTotal: cost, isArrival: 1 }),
    pop: () => (heap.size === 0 ? undefined : popInto(heap, popped)),
  };
}

/** A candidate as a slot holds it. */
interface Entry { key: number; start: number; cost: number; lowestTotal: number; isArrival: 0 | 1 }

/** Empty slots for as many pushes as the capacity. */
function slotsOf(capacity: number): Slots {
  return { keys: new Int32Array(capacity), starts: new Int32Array(capacity), costs: new Float64Array(capacity), arrivals: new Uint8Array(capacity), count: 0 };
}

/** Takes the entry in the next slot and ranks it. */
function push(heap: Heap, entry: Entry): void {
  if (heap.slots.count === heap.order.length) grow(heap);

  const { slots } = heap;
  const slot = slots.count;

  slots.keys[slot] = entry.key;
  slots.starts[slot] = entry.start;
  slots.costs[slot] = entry.cost;
  slots.arrivals[slot] = entry.isArrival;
  slots.count += 1;
  heap.order[heap.size] = slot;
  heap.totals[heap.size] = entry.lowestTotal;
  heap.size += 1;
  siftUp(heap, heap.size - 1);
}

/** Doubles the room for pushes. */
function grow(heap: Heap): void {
  const bigger = slotsOf(heap.order.length * 2);
  const { slots, order, totals } = heap;

  bigger.keys.set(slots.keys);
  bigger.starts.set(slots.starts);
  bigger.costs.set(slots.costs);
  bigger.arrivals.set(slots.arrivals);
  bigger.count = slots.count;
  heap.slots = bigger;
  heap.order = new Int32Array(bigger.keys.length);
  heap.order.set(order);
  heap.totals = new Float64Array(bigger.keys.length);
  heap.totals.set(totals);
}

/** Moves the candidate that leaves first out of the heap and into the reused object. */
function popInto(heap: Heap, popped: Candidate): Candidate {
  const { slots, order, totals } = heap;
  const first = order[0];

  popped.key = slots.keys[first];
  popped.start = slots.starts[first];
  popped.cost = slots.costs[first];
  popped.isArrival = slots.arrivals[first] === 1;
  heap.size -= 1;
  order[0] = order[heap.size];
  totals[0] = totals[heap.size];
  siftDown(heap);

  return popped;
}

/** Moves the slot at the position up, shifting each parent that leaves after it down. */
function siftUp(heap: Heap, start: number): void {
  const { order, totals } = heap;
  const slot = order[start];
  const total = totals[start];
  let position = start;

  for (let parent = (position - 1) >> 2; position > 0 && leavesBefore(heap, total, slot, parent); parent = (position - 1) >> 2) {
    order[position] = order[parent];
    totals[position] = totals[parent];
    position = parent;
  }

  order[position] = slot;
  totals[position] = total;
}

/** Moves the first slot down: the hole it leaves is filled by the earlier child, all the way to the bottom where the slot, being one of the last pushed and so rarely early, then climbs back to where it belongs. */
function siftDown(heap: Heap): void {
  const { order, totals, size } = heap;
  const slot = order[0];
  const total = totals[0];
  let position = 0;

  for (let child = earlierChild(heap, position); child < size; child = earlierChild(heap, position)) {
    order[position] = order[child];
    totals[position] = totals[child];
    position = child;
  }

  order[position] = slot;
  totals[position] = total;
  siftUp(heap, position);
}

/** The position of the child that leaves first, past the end when there is none. */
function earlierChild(heap: Heap, position: number): number {
  const first = 4 * position + 1;
  const last = Math.min(first + 3, heap.size - 1);
  let earlier = first;

  for (let child = first + 1; child <= last; child += 1) earlier = leavesBeforeAt(heap, child, earlier) ? child : earlier;

  return earlier;
}

/** Whether the candidate in the slot, with its total, leaves before the one at the position in the heap. */
function leavesBefore(heap: Heap, total: number, slot: number, position: number): boolean {
  if (total !== heap.totals[position]) return total < heap.totals[position];

  return slotLeavesBefore(heap.slots, slot, heap.order[position]);
}

/** Whether the candidate at the first position in the heap leaves before the one at the second. */
function leavesBeforeAt(heap: Heap, first: number, second: number): boolean {
  if (heap.totals[first] !== heap.totals[second]) return heap.totals[first] < heap.totals[second];

  return slotLeavesBefore(heap.slots, heap.order[first], heap.order[second]);
}

/** Whether the candidate in the first slot leaves before the one in the second when their totals tie: the lower cost, then the earlier start, then the earlier push, the lower slot. */
function slotLeavesBefore({ costs, starts }: Slots, first: number, second: number): boolean {
  return (costs[first] - costs[second] || starts[first] - starts[second] || first - second) < 0;
}
