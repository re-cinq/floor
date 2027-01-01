// The cluster of a secrets replay: the in-memory Kubernetes, with the chart's admission policy where it is installed.
import { kubeError } from "../cluster-agent/kube-objects.js";
import { MemoryKube } from "../cluster-agent/memory-kube.js";

export const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
const FORBIDDEN = 403;

export class SecretsKube extends MemoryKube {
  private policy = false;

  constructor(now: () => number) {
    super(now);
    const patch = this.core.patchNamespacedSecret;

    this.core.patchNamespacedSecret = async (args) => {
      this.enforcePolicy(args.name);

      return patch(args);
    };
  }

  get policyInstalled(): boolean {
    return this.policy;
  }

  installPolicy(): void {
    this.policy = true;
  }

  /** Whether a Secret of that name is there that the floor did not make. */
  ofOthers(name: string): boolean {
    const found = this.find("secrets", name);

    if (!found) return false;
    const { labels = {} } = found.metadata;

    return labels[MANAGED_BY_LABEL] !== "floor";
  }

  private enforcePolicy(name: string): void {
    if (this.policyInstalled && this.ofOthers(name)) throw kubeError(FORBIDDEN, `the admission policy refuses a write of secrets "${name}"`);
  }
}
