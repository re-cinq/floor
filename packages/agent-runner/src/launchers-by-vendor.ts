// Routes each visit to the launcher registered for its model's vendor, so one loop can run some vendors here and others in a pod.
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import { vendorOf, vendors, type Vendor } from "./vendor.js";

export interface LaunchersByVendorOptions {
  /** The launcher of each vendor that has its own. */
  byVendor: Partial<Record<Vendor, AgentLauncher>>;
  /** Launches every model whose vendor has no launcher of its own. */
  fallback: AgentLauncher;
}

/** Refuses a `byVendor` key that is not one of `vendors`. */
export function enforceVendorKeys(byVendor: LaunchersByVendorOptions["byVendor"]): void {
  Object.keys(byVendor).forEach((key) => enforce((vendors as readonly string[]).includes(key), `no vendor ${key}: vendors are ${vendors.join(", ")}`));
}

/** The launcher registered for the model's vendor, if it has one of its own. */
function launcherOfVendor(byVendor: LaunchersByVendorOptions["byVendor"], model: string): AgentLauncher | undefined {
  return byVendor[vendorOf(model)];
}

/** The name of the launcher that runs this model: its vendor's, or `fallbackName` when the vendor has none. */
export function launcherNameFor(byVendor: LaunchersByVendorOptions["byVendor"], model: string, fallbackName: string): string {
  return launcherOfVendor(byVendor, model)?.name ?? fallbackName;
}

export class LaunchersByVendor implements AgentLauncher {
  /** Never shown as who answers a visit: `nameFor` gives the launcher's own name. */
  readonly name = "by vendor";

  private readonly launchedBy = new Map<string, AgentLauncher>();

  /** Refuses a `byVendor` key that is not one of `vendors`. */
  constructor(private readonly options: LaunchersByVendorOptions) {
    enforceVendorKeys(options.byVendor);
  }

  /** The name of the launcher that runs this model. */
  nameFor(model: string): string {
    return launcherNameFor(this.options.byVendor, model, this.options.fallback.name);
  }

  /** Starts the visit on the launcher of its model's vendor, or the fallback; rejects when that launcher does. */
  launch(visitId: string, brief: VisitBrief): Promise<void> {
    const launcher = this.launcherFor(brief.settings?.model ?? "");
    this.launchedBy.set(visitId, launcher);

    return launcher.launch(visitId, brief);
  }

  /** Stops the visit on the launcher that started it; a visit never launched here is no error. */
  async abort(visitId: string): Promise<void> {
    await this.launchedBy.get(visitId)?.abort(visitId);
    this.launchedBy.delete(visitId);
  }

  /** The ended agents of every launcher, those registered by vendor first; a launcher registered twice is asked once. */
  async ended(): Promise<EndedAgent[]> {
    const launchers = [...new Set([...Object.values(this.options.byVendor), this.options.fallback])];
    const endedByLauncher = await Promise.all(launchers.map((launcher) => launcher.ended()));

    return endedByLauncher.flat();
  }

  private launcherFor(model: string): AgentLauncher {
    return launcherOfVendor(this.options.byVendor, model) ?? this.options.fallback;
  }
}
