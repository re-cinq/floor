// The Kubernetes Secret an agent's own secrets are read from: one for each repository, named by the floor alone, so an agent file of one repository cannot reach the Secret of another. The rule is public (website/src/content/docs/specs/agent-file.md, "Secrets"): an operator makes the Secret under this name.
import { createHash } from "node:crypto";

/** What every repository Secret's name starts with, and `agent-secrets`, which holds the model keys, does not. */
export const REPOSITORY_SECRET_PREFIX = "agent-secrets-";
const PREFIX = REPOSITORY_SECRET_PREFIX;
const HASH_LENGTH = 16;
/** What a Kubernetes label value takes; a Secret's name may be longer, and this one never is. */
const MAX_LENGTH = 63;
const MAX_READABLE = MAX_LENGTH - PREFIX.length - HASH_LENGTH - 1;

/** `agent-secrets-<owner>-<name>-<hash>` for the repository `host/owner/name`: owner and name in lower case with every run of other characters a `-`, cut to fit 63 characters, then 16 hex characters of the sha256 of the whole repository in lower case. The hash is what tells two repositories apart; the rest is for a person reading the namespace. */
export function repositorySecretName(repo: string): string {
  const named = repo.toLowerCase();
  const hash = createHash("sha256").update(named).digest("hex").slice(0, HASH_LENGTH);
  const readable = readablePart(named);

  return readable ? `${PREFIX}${readable}-${hash}` : `${PREFIX}${hash}`;
}

// Owner and name without the host, which is the same for every repository of an install.
function readablePart(named: string): string {
  const ownerAndName = named.includes("/") ? named.slice(named.indexOf("/") + 1) : named;

  return trimmed(trimmed(ownerAndName.replace(/[^a-z0-9]+/g, "-")).slice(0, MAX_READABLE));
}

function trimmed(text: string): string {
  return text.replace(/^-+|-+$/g, "");
}
