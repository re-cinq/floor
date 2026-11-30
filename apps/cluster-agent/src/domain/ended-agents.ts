// Pure: which visits' Agents ended long enough ago that their report, had it been sent, would have arrived. Each is told to the floor as failed, whatever its phase: see ../../README.md, "An Agent that ended without its visit reporting".
import { isFinishedVisitAgent, type ListedAgent } from "./recipe-sweep.js";

const NAME_PREFIX = "floor-";

/** What one process remembers between checks, and no longer than kube lists the Agent. */
export interface EndedMemory {
  /** When each finished Agent was first seen finished, epoch ms, by its name: the time it ended, for a status that carries none. */
  seenAt: ReadonlyMap<string, number>;
  /** The Agents whose visit the floor has been told of, or already held a report for. */
  told: ReadonlySet<string>;
}

export interface EndedVisit {
  visitId: string;
  phase: string;
}

export const NOTHING_REMEMBERED: EndedMemory = { seenAt: new Map(), told: new Set() };

/** The visits to fail now, and what to remember for the next check. */
export function unreportedEnded(agents: readonly ListedAgent[], memory: EndedMemory, when: { now: number; graceMs: number }): { due: EndedVisit[]; memory: EndedMemory } {
  const ended = agents.filter(isFinishedVisitAgent);
  const seenAt = new Map(ended.map((agent) => [agent.name, memory.seenAt.get(agent.name) ?? when.now]));
  const told = new Set(ended.map((agent) => agent.name).filter((name) => memory.told.has(name)));
  const overdue = ended.filter((agent) => !told.has(agent.name) && when.now - endedAt(agent, seenAt.get(agent.name)!) >= when.graceMs);

  return { due: overdue.map((agent) => ({ visitId: agent.name.slice(NAME_PREFIX.length), phase: agent.phase ?? "" })), memory: { seenAt, told } };
}

/** The same memory, with these visits told. */
export function toldOf(memory: EndedMemory, visitIds: readonly string[]): EndedMemory {
  return { seenAt: memory.seenAt, told: new Set([...memory.told, ...visitIds.map((visitId) => `${NAME_PREFIX}${visitId}`)]) };
}

// The subsystem's own completion time when the status carries one that reads as a time; otherwise when this process first saw the Agent finished.
function endedAt(agent: ListedAgent, firstSeenAt: number): number {
  const completed = Date.parse(agent.completedAt ?? "");

  return Number.isFinite(completed) ? completed : firstSeenAt;
}
