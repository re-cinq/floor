// Where an agent's own secrets come from. A provider makes the secrets one visit's definition names readable by its pod and answers where each is: a key of a Kubernetes Secret in the agents' namespace, which the kubelet reads when the pod starts. It never answers a value, so none passes through the Agent, the recipe or a log. See README.md, "Where an agent's secrets come from".
import { LaunchRefused } from "@floor/agent-runner";
import type { SecretRef } from "@re-cinq/floor-contracts";

/** A secret of the agent as the subsystem reads it: `secret` names the Secret holding the key `ref`, which the subsystem's contract gains with the release that honours it. */
export type AgentSecret = SecretRef & { secret: string };

export interface SecretsRequest {
  visitId: string;
  /** The Secret the floor names for the run's repository; undefined for a run with none, or a definition that names no secrets. */
  repositorySecret: string | undefined;
  /** What the agent definition names: the environment variable, and the key it is valued from. */
  secrets: SecretRef[];
}

export interface SecretsProvider {
  /** Where the pod reads each secret, in the order asked; empty for none. Rejects, before anything of the visit is written, when a secret cannot be provided. A provider that keeps its values outside the cluster writes them into a Secret named `agent-secrets-…` first and answers that. */
  provide(request: SecretsRequest): Promise<AgentSecret[]>;
}

/** The secrets as they already are in the cluster: keys of the repository's own Secret, which an operator or a sync made. It reads and writes nothing: the kubelet resolves each key with the node's own access, so the cluster agent needs no permission on the Secret. */
export const kubernetesSecretsProvider: SecretsProvider = {
  provide({ visitId, repositorySecret, secrets }) {
    if (secrets.length === 0) return Promise.resolve([]);
    if (!repositorySecret) return Promise.reject(new LaunchRefused(`station run "${visitId}" names the secret "${secrets[0]!.name}", and its brief names no Secret of a repository to read it from`));

    return Promise.resolve(secrets.map(({ name, ref }) => ({ name, ref, secret: repositorySecret })));
  },
};
