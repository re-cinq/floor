// The secrets an agent definition's `config` may name for the agent itself (website/src/content/docs/specs/agent-file.md, "Secrets").
import { z } from "zod";

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// A secret of the agent itself: an environment variable of its container, valued from a key of the Secret kept for the run's repository.
const agentSecret = z.strictObject({
  name: z.string().regex(ENV_NAME, "an environment variable name: letters, digits and _, not starting with a digit").describe("The environment variable the agent gets the secret as."),
  ref: z.string().min(1).describe("The key holding the value, in the Kubernetes Secret kept for the run's repository in the agents' namespace."),
});

function repeatedNames(secrets: { name: string }[]): number[] {
  return secrets.flatMap((secret, index) => (secrets.findIndex((other) => other.name === secret.name) < index ? [index] : []));
}

export const agentSecrets = z.array(agentSecret).superRefine((secrets, context) => {
  for (const index of repeatedNames(secrets)) context.addIssue({ code: "custom", path: [index, "name"], message: `"${secrets[index]!.name}" is named twice` });
});
