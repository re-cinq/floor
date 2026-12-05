import type { TestReadResult } from "@/socket/studio-connection";

type VisitRow = TestReadResult["visits"][number];

/** Opens on what came out when there is an answer or a form to give one, else on what went in. */
export function openingTabOf({ report, isAnswerable }: Pick<VisitRow, "report"> & { isAnswerable: boolean }): "What went in" | "What came out" {
  return report || isAnswerable ? "What came out" : "What went in";
}
