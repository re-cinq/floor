import { delimiter, join } from "node:path";

export type Harness = "claude" | "codex";

const harnessesByPreference: Harness[] = ["claude", "codex"];

export function harnessOn(pathValue: string, isExecutable: (file: string) => boolean): Harness | undefined {
  const directories = pathValue.split(delimiter).filter((directory) => directory !== "");

  return harnessesByPreference.find((harness) => directories.some((directory) => isExecutable(join(directory, harness))));
}
