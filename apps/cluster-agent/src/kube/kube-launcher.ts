// The launcher of the deployed agent: a visit's Agent is a Kubernetes resource, and its tokens live in one Secret.
import type { SubsystemVersions, VisitBrief } from "@re-cinq/floor-contracts";
import { LaunchRefused, type AgentLauncher, type EndedAgent } from "@floor/agent-runner";
import { agentNameOf, buildAgentTriple, visitIdOf } from "../domain/agent-triple.js";
import { gatewayTokenKeyPrefix, gatewayTokenKeys } from "../domain/gateway-token-keys.js";
import { modelSecretKeyFor } from "../domain/model-secret.js";
import { isFinishedVisitAgent } from "../domain/recipe-sweep.js";
import { kubernetesSecretsProvider, type AgentSecret, type SecretsProvider } from "../domain/secrets-provider.js";
import { secretsSubsystemProblem } from "../domain/secrets-subsystem.js";
import type { KubeRecipeHolderDeps } from "./kube-recipe-holder.js";
import type { SecretKeyWriter } from "./secret-writer.js";

export const DEFAULT_SECRET_NAME = "agent-secrets";

export interface KubeLauncherDeps extends KubeRecipeHolderDeps {
  secrets: SecretKeyWriter;
  secretName: string;
  /** The keys of the secret dispatches write visit tokens into, as it holds them now. Left out, an ended agent's token is unknown. */
  readKeys?: (secretName: string) => Promise<Record<string, string>>;
  /** Where the secrets an agent definition names come from. Left out, they are keys of the repository's own Kubernetes Secret. */
  secretsProvider?: SecretsProvider;
  /** The agent subsystem this cluster runs. A visit that names secrets is refused unless it answers a release that reads them from the Secret named. */
  readSubsystem?: () => Promise<SubsystemVersions | null>;
}

export function tokenSecretKey(visitId: string): string {
  return `visit-${visitId}-token`;
}

/** The subsystem reads a `headers_secret` as a block of `Name: value` lines; a bare token has no colon, and is dropped without a word. */
export function authorizationHeader(token: string): string {
  return `Authorization: Bearer ${token}`;
}

/** The token in what `authorizationHeader` wrote, or null for anything else. */
export function tokenOfHeader(header: string | undefined): string | null {
  const prefix = authorizationHeader("");

  return header?.startsWith(prefix) && header.length > prefix.length ? header.slice(prefix.length) : null;
}

export class KubeLauncher implements AgentLauncher {
  readonly name = "in a Kubernetes pod";
  constructor(private readonly deps: KubeLauncherDeps) {}

  async launch(visitId: string, brief: VisitBrief): Promise<void> {
    const { resources, secrets, secretName, modelSecretKeys, skillsTokenServer, secretsProvider = kubernetesSecretsProvider } = this.deps;

    if (!brief.settings) throw new LaunchRefused(`station run "${visitId}" dispatched an agent with no settings, so there is no image to run`);
    const settings = brief.settings;
    // Before anything is written: a server that asks for a gateway token the brief does not carry fails the dispatch here, with no secret key and no pod.
    const gatewayTokens = gatewayTokenKeys({ visitId, servers: settings.mcpServers, serverTokens: brief.serverTokens });

    // Also before anything is written: a secret that cannot be provided.
    const agentSecrets = await secretsProvider.provide({ visitId, repositorySecret: brief.repositorySecret, secrets: settings.secrets ?? [] });

    await this.refuseSecretsOnAnOlderSubsystem(visitId, agentSecrets);
    await secrets.setKey(secretName, tokenSecretKey(visitId), authorizationHeader(brief.token));
    await this.writeGatewayTokens(visitId, gatewayTokens.entries);
    const triple = buildAgentTriple({
      ...brief,
      visitId,
      tokenSecretKey: tokenSecretKey(visitId),
      visitToken: brief.token,
      gatewayTokenKeys: gatewayTokens.keyOf,
      skillsTokenServer,
      modelSecretKey: brief.modelSecretKey ?? modelSecretKeyFor(settings.model, modelSecretKeys),
      fallbackSecretKey: modelSecretKeyFor(settings.modelFallback, modelSecretKeys),
      secretName,
      agentSecrets,
      settings,
    });

    await resources.apply(triple);
  }

  private async refuseSecretsOnAnOlderSubsystem(visitId: string, agentSecrets: AgentSecret[]): Promise<void> {
    if (agentSecrets.length === 0) return;
    const problem = secretsSubsystemProblem((await this.deps.readSubsystem?.()) ?? null);

    if (problem) throw new LaunchRefused(`station run "${visitId}" names the secret "${agentSecrets[0]!.name}", and ${problem}`);
  }

  async abort(visitId: string): Promise<void> {
    const { resources, secrets, secretName } = this.deps;

    await resources.delete(agentNameOf(visitId));
    await secrets.deleteKey(secretName, tokenSecretKey(visitId)).catch(() => undefined);
    await secrets.replaceKeys(secretName, gatewayTokenKeyPrefix(visitId), {}).catch(() => undefined);
  }

  async ended(): Promise<EndedAgent[]> {
    const { resources, secretName, readKeys } = this.deps;
    const agents = await resources.agents();
    let keys: Promise<Record<string, string>> | undefined;
    // One read of the secret per check, and none when no agent's token is asked for.
    const readOnce = () => (keys ??= readKeys ? readKeys(secretName) : Promise.resolve<Record<string, string>>({}));

    return agents.filter(isFinishedVisitAgent).map((agent) => {
      const visitId = visitIdOf(agent.name);

      return { visitId, phase: agent.phase, completedAt: agent.completedAt, failureReason: agent.failureReason, exitCode: agent.exitCode, token: async () => tokenOfHeader((await readOnce())[tokenSecretKey(visitId)]) };
    });
  }

  // Replaced whole, so a dispatch delivered again holds the tokens of its newest brief and none of an earlier one. A visit no server of which asks costs the Secret no write.
  private async writeGatewayTokens(visitId: string, entries: Record<string, string>): Promise<void> {
    if (Object.keys(entries).length === 0) return;

    await this.deps.secrets.replaceKeys(this.deps.secretName, gatewayTokenKeyPrefix(visitId), entries);
  }
}
