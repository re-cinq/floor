import type { TestRunListings } from "@/socket/studio-connection";

export interface RunGroup {
  label: string;
  runs: TestRunListings;
}

export function groupRunsByDay(runs: TestRunListings, now: Date): RunGroup[] {
  const newestFirst = [...runs].sort((earlier, later) => later.startedAt.localeCompare(earlier.startedAt));
  const labelled = newestFirst.map((run) => ({ run, label: dayLabel(new Date(run.startedAt), now) }));
  const labels = [...new Set(labelled.map(({ label }) => label))];

  return labels.map((label) => ({
    label,
    runs: labelled.filter((entry) => entry.label === label).map(({ run }) => run),
  }));
}

function dayLabel(date: Date, now: Date): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(date) === dayKey(now)) return "Today";
  if (dayKey(date) === dayKey(yesterday)) return "Yesterday";

  return date.toLocaleDateString([], { dateStyle: "medium" });
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}
