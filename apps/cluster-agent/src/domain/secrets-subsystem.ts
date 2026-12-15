// Whether this cluster's agent subsystem reads a secret from the Secret its entry names. One older than 0.23.0 ignores the name and reads the key from agent-secrets, the Secret every agent shares, so a visit that names secrets is refused there instead of dispatched.
import type { SubsystemVersions } from "@re-cinq/floor-contracts";

const FIRST_MINOR = 23;

/** Why a visit that names secrets cannot run on a cluster with this subsystem; empty when it can. */
export function secretsSubsystemProblem(subsystem: SubsystemVersions | null): string {
  if (!subsystem) return "this cluster's ai-agent-subsystem names no version, and one older than v0.23.0 reads every secret from agent-secrets";
  if (readsTheNamedSecret(subsystem.version)) return "";

  return `this cluster runs ai-agent-subsystem ${subsystem.version}, which reads every secret from agent-secrets; a secret of a repository needs v0.23.0 or later`;
}

function readsTheNamedSecret(version: string): boolean {
  const match = /^v?(\d+)\.(\d+)\.\d+$/.exec(version);

  if (!match) return false;

  return Number(match[1]) > 0 || Number(match[2]) >= FIRST_MINOR;
}
