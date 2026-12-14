// What starts and stops a visit's agent, so the pull loop does not care whether it runs in Kubernetes or on a developer's machine.
import type { VisitBrief } from "@re-cinq/floor-contracts";

/** An agent that has finished; its visit token is read only when asked for. */
export interface EndedAgent {
  visitId: string;
  phase: string;
  /** When it finished, as the launcher reports it; absent when unknown. */
  completedAt?: string;
  /** Why the Job failed, as the launcher reports it (such as `DeadlineExceeded: ...`); absent when unknown. */
  failureReason?: string;
  /** The agent container's own exit code, such as 137 after an OOM kill; absent when unknown. */
  exitCode?: number;
  /** The visit token it was launched with; null when unknown. */
  token(): Promise<string | null>;
}

export interface AgentLauncher {
  /** How a person reads which launcher runs a visit. */
  readonly name: string;
  /** Starts the visit's agent from its brief; rejects when it cannot. */
  launch(visitId: string, brief: VisitBrief): Promise<void>;
  /** Stops the visit's agent and forgets its tokens; a visit it never launched is no error. */
  abort(visitId: string): Promise<void>;
  /** The agents that have finished. */
  ended(): Promise<EndedAgent[]>;
}
