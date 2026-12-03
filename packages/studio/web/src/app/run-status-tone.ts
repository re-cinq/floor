import type { TestReadResult } from "@/socket/studio-connection";

export type Tone = "wait" | "success" | "danger" | "neutral";

export function statusTone({ status, ending }: Pick<TestReadResult, "status" | "ending">): Tone {
  if (status === "running" || status === "waiting") return "wait";

  if (!ending) return "neutral";

  return ending.outcome === "finished" ? "success" : "danger";
}
