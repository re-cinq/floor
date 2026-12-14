// Pure: which visits' Agents ended long enough ago that their report, had it been sent, would have arrived. Each is told to the floor as failed, whatever its phase: see ../README.md, "An Agent that ended without its visit reporting".

import type { EndedAgent } from "./agent-launcher.js";

/** What one process remembers between checks, and no longer than the launcher lists the agent. */
export interface EndedMemory {
  /** When each finished agent was first seen finished, epoch ms, by its visit id: the time it ended, for a status that carries none. */
  seenAt: ReadonlyMap<string, number>;
  /** The visit ids the floor has been told of, or already held a report for. */
  told: ReadonlySet<string>;
}

export type EndedVisit = Pick<EndedAgent, "visitId" | "phase" | "failureReason" | "exitCode">;

/** `Failed: <failureReason>, exit code <n>`, each part only when the launcher gave it; an exit code of 0 says nothing went wrong in the container, so it is left out. */
export function describeEnded({ phase, failureReason, exitCode }: Omit<EndedVisit, "visitId">): string {
  const exit = exitCode ? `exit code ${exitCode}` : "";
  const cause = [failureReason, exit].filter(Boolean).join(", ");

  return cause ? `${phase}${failureReason ? ": " : ", "}${cause}` : phase;
}

export const NOTHING_REMEMBERED: EndedMemory = { seenAt: new Map(), told: new Set() };

/** The visits to fail now, and what to remember for the next check. */
export function unreportedEnded(ended: readonly Omit<EndedAgent, "token">[], memory: EndedMemory, when: { now: number; graceMs: number }): { due: EndedVisit[]; memory: EndedMemory } {
  const seenAt = new Map(ended.map((agent) => [agent.visitId, memory.seenAt.get(agent.visitId) ?? when.now]));
  const told = new Set(ended.map((agent) => agent.visitId).filter((visitId) => memory.told.has(visitId)));
  const overdue = ended.filter((agent) => !told.has(agent.visitId) && when.now - endedAt(agent, seenAt.get(agent.visitId)!) >= when.graceMs);

  return { due: overdue.map(({ visitId, phase, failureReason, exitCode }) => ({ visitId, phase, failureReason, exitCode })), memory: { seenAt, told } };
}

/** The same memory, with these visits told. */
export function toldOf(memory: EndedMemory, visitIds: readonly string[]): EndedMemory {
  return { seenAt: memory.seenAt, told: new Set([...memory.told, ...visitIds]) };
}

// The subsystem's own completion time when the status carries one that reads as a time; otherwise when this process first saw the Agent finished.
function endedAt(agent: Pick<EndedAgent, "completedAt">, firstSeenAt: number): number {
  const completed = Date.parse(agent.completedAt ?? "");

  return Number.isFinite(completed) ? completed : firstSeenAt;
}
