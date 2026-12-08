import type { VisitRecord } from "./visit-record.js";

export interface EarlierAnswer {
  run: string;
  folder: string;
  visit: string;
  iteration: number;
  reportedAt: string;
  outcome: string;
  produced: Record<string, string>;
}

interface RunVisits {
  run: string;
  folder: string;
  records: Pick<VisitRecord, "id" | "node" | "iteration" | "reportedAt" | "outcome" | "produced" | "error">[];
}

export function earlierAnswersOf(runs: RunVisits[], node: string): EarlierAnswer[] {
  return runs
    .flatMap(({ run, folder, records }) =>
      records
        .filter((record) => record.node === node && record.error === undefined)
        .map((record) => ({
          run,
          folder,
          visit: record.id,
          iteration: record.iteration,
          reportedAt: record.reportedAt,
          outcome: record.outcome,
          produced: record.produced ?? {},
        })),
    )
    .sort((earlier, later) => later.reportedAt.localeCompare(earlier.reportedAt));
}
