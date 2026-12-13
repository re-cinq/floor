import { vendorOf } from "@floor/agent-runner/vendor";
import type { Effort, ModelsListing } from "./protocol.js";

/** One model the machine can run, with where it was named. */
export interface ModelRow {
  model: string;
  vendor: "claude" | "codex" | "exec" | "gemini" | "opencode";
  sources: ("cluster" | "cli" | "agent" | "prices" | "experiment")[];
  price?: { inputPerMillion: number; outputPerMillion: number };
  efforts: Effort[];
  unavailable?: string;
}

const EFFORTS: Effort[] = ["low", "medium", "high"];

export function modelRowOf({ model, sources, price }: Pick<ModelRow, "model" | "sources" | "price">, clis: ModelsListing["clis"]): ModelRow {
  const vendor = vendorOf(model);
  const unavailable = unavailableReason(vendor, clis);

  return {
    model,
    vendor,
    sources,
    ...(price && { price }),
    efforts: vendor === "claude" || vendor === "codex" ? EFFORTS : [],
    ...(unavailable && { unavailable }),
  };
}

function unavailableReason(vendor: string, clis: ModelsListing["clis"]): string | undefined {
  if (vendor === "opencode" || vendor === "exec") return `Studio cannot run ${vendor} models`;

  return clis.some((cli) => cli.name === vendor && !cli.found) ? `${vendor} is not on the PATH` : undefined;
}
