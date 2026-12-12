// The overlay of a collection on a local directory, and the lines a lint prints about it: no floor, no network.
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { agentsOverlay, type ShippedCatalog } from "./agents.js";
import { collectionOverlay, type CollectionOverlay } from "./collection.js";
import { changeReportOf } from "./change-report.js";
import { changedLines } from "./changed-lines.js";
import { collectionSettingsIn } from "./collection-settings.js";
export { COLLECTION_SETTINGS_FILE, hostKeysIn } from "./collection-settings.js";
import { enforce } from "./enforce.js";
import type { Environment } from "./environment.js";
import { withoutReplacedFiles } from "./group-precedence.js";
import { isCollectionFile, pipelineFolderOf, type CollectionFile } from "./paths.js";

/** Stands in for the install's environment: whether a variable is set there is not the collection's to know. */
const ANY_ENVIRONMENT_VARIABLE = new Proxy<Record<string, string | undefined>>({}, { get: (variables, name) => `${String(name)}-for-lint` });

/** Nothing is shipped: a collection is checked on its own. */
const NOTHING_SHIPPED: ShippedCatalog = { pipelines: [], agents: new Map() };

export async function lintCollectionDirectory(root: string, hostKeys: readonly string[] = [], shipped: ShippedCatalog = NOTHING_SHIPPED): Promise<CollectionOverlay> {
  return readCollectionDirectory(root, { hostKeys, env: ANY_ENVIRONMENT_VARIABLE, shipped });
}

/** The collection in a directory, with `${NAME}` filled from the environment given, and the host keys given joined by the ones its `floor-collection.yaml` names. Nothing is shipped unless a catalog is given. */
export async function readCollectionDirectory(root: string, given: { hostKeys: readonly string[]; env: Environment; shipped?: ShippedCatalog }): Promise<CollectionOverlay> {
  const settings = await collectionSettingsIn(root);
  const hostKeys = [...given.hostKeys, ...settings.hostKeys];

  return collectionOverlay({ files: await collectionFilesIn(root), ...given, hostKeys, groups: settings.groups, shipped: given.shipped ?? NOTHING_SHIPPED });
}

/** The catalog a directory laid out as a collection stands for: the lines and the agents it holds are the ones shipped. */
export async function shippedCatalogIn(root: string, hostKeys: readonly string[] = []): Promise<ShippedCatalog> {
  const settings = await collectionSettingsIn(root);
  const files = withoutReplacedFiles(await collectionFilesIn(root), settings.groups);
  const { agents, refused } = agentsOverlay({ files, shipped: NOTHING_SHIPPED, env: ANY_ENVIRONMENT_VARIABLE, hostKeys: [...hostKeys, ...settings.hostKeys] });

  enforce(refused.length === 0, refused.map(({ path, reason }) => `${path}: ${reason}`).join("\n"));
  const folders = files.flatMap((file) => pipelineFolderOf(file.path) ?? []);

  return { pipelines: [...new Set(folders)], agents: new Map([...agents].map(([name, agent]) => [name, agent.settings])) };
}

export interface LintCommand {
  directory?: string;
  hostKeys: readonly string[];
  /** A directory in the layout of a collection, holding what the host ships. */
  shippedDirectory?: string;
  /** A directory holding the collection to compare with: lint's lines go to err and out holds only the change report. */
  graphAgainstDirectory?: string;
}

/** Where the lint command prints: out for what a caller reads, err for what a person reads. */
export interface LintOutput {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** The `lint` command: the exit code is 0 clean, 1 refused, 2 when the call is wrong. */
export async function lintCommand(given: LintCommand, usage: string, output: LintOutput): Promise<number> {
  if (!given.directory) {
    output.err(usage);

    return 2;
  }

  const shipped = given.shippedDirectory ? await shippedCatalogIn(given.shippedDirectory, given.hostKeys) : undefined;

  if (!given.graphAgainstDirectory) return printCollectionLint(given.directory, given.hostKeys, output.out, shipped);

  const head = await lintCollectionDirectory(given.directory, given.hostKeys, shipped);
  const code = printLintOf(head, output.err);

  if (code !== 0) return code;

  printChangeReport(head, await lintCollectionDirectory(given.graphAgainstDirectory, given.hostKeys, shipped), output);

  return code;
}

/** Prints what a graph-against run adds to the head's lint: the change report, or why there is none. */
function printChangeReport(head: CollectionOverlay, base: CollectionOverlay, output: LintOutput): void {
  if (base.refused.length > 0) return output.err("no change report: the collection to compare with is refused");

  const report = changeReportOf(changedLines(base.pipelines, head.pipelines));

  if (report) output.out(report);
}

/** Prints the refused files and answers the exit code: 0 clean, 1 refused. */
export async function printCollectionLint(root: string, hostKeys: readonly string[], print: (line: string) => void, shipped: ShippedCatalog = NOTHING_SHIPPED): Promise<number> {
  return printLintOf(await lintCollectionDirectory(root, hostKeys, shipped), print);
}

function printLintOf({ refused, counts }: CollectionOverlay, print: (line: string) => void): number {
  for (const { path, reason } of refused) print(`${path}: ${reason}`);
  if (refused.length > 0) return 1;
  print(`collection ok: ${counts.agents} agents, ${counts.pipelines} pipelines, ${counts.extensions} extensions`);

  return 0;
}

/** The files of a collection on disk, each with its path from the root: the ones a collection reads or refuses. */
export async function collectionFilesIn(root: string): Promise<CollectionFile[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => isCollectionFile(path) && !path.startsWith(".git/"));

  return Promise.all(paths.map(async (path) => ({ path, text: await readFile(join(root, path), "utf8") })));
}
