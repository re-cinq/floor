import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import type { CellResult } from "../../protocol.js";

const execFile = promisify(execFileCallback);
const MAX_OUTPUT_BYTES = 268_435_456;

export type Reference = NonNullable<CellResult["reference"]>;

export interface ReferenceInput {
  checkout: string;
  subjectRepo: string;
  startSha: string;
  referenceSha: string;
  env: NodeJS.ProcessEnv;
}

/** Shared files over all files of both sides, 1 when both are empty. */
export function jaccardOf(left: string[], right: string[]): number {
  const known = new Set(right);
  const all = new Set([...left, ...right]);

  if (all.size === 0) return 1;

  return left.filter((file) => known.has(file)).length / all.size;
}

/** The agent's files and lines since `startSha`, read from `agentIndexEnv`'s index, against the files the reference changed, read from the subject repository so `referenceSha` is never fetched into the checkout. */
export async function referenceOf(input: ReferenceInput, agentIndexEnv: NodeJS.ProcessEnv = input.env): Promise<Reference> {
  const { checkout, subjectRepo, startSha, referenceSha } = input;
  const agent = await execFile("git", ["-C", checkout, "diff", "--cached", "--numstat", "--no-renames", "-z", startSha], { env: agentIndexEnv, maxBuffer: MAX_OUTPUT_BYTES });
  const reference = await execFile("git", ["-C", subjectRepo, "diff", "--name-only", "--no-renames", "-z", startSha, referenceSha], { env: input.env, maxBuffer: MAX_OUTPUT_BYTES });
  const changes = entriesOf(agent.stdout).map(changeOf);
  const files = changes.map((change) => change.file).sort();
  const referenceFiles = entriesOf(reference.stdout).sort();

  return {
    files,
    additions: changes.reduce((sum, change) => sum + change.additions, 0),
    deletions: changes.reduce((sum, change) => sum + change.deletions, 0),
    reference_files: referenceFiles,
    jaccard_files: jaccardOf(files, referenceFiles),
  };
}

function entriesOf(output: string): string[] {
  return output.split("\0").filter((entry) => entry !== "");
}

/** One `numstat -z` entry: `added\tdeleted\tpath`, with `-` counts for a binary file. */
function changeOf(entry: string): { file: string; additions: number; deletions: number } {
  const [added = "", deleted = "", ...path] = entry.split("\t");

  return { file: path.join("\t"), additions: Number(added) || 0, deletions: Number(deleted) || 0 };
}
