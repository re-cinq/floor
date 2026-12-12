// The layout of a collection: `<line>/assembly-line.yaml`, `<line>/agents/<agent>.md` and `<line>/agents/<agent>.extra.md`, where a line folder may sit inside a group folder. A line folder written before the file was renamed holds `pipeline.yaml`, which is read as the same thing.
/** The host's own top folders: the skills it serves its agents and the experiments it keeps, not lines. */
const HOST_FOLDERS = ["skills", "agent-skills", "experiments"];

/** A line or group folder: any name but node_modules, a host folder or one starting with a dot. */
const FOLDER = String.raw`(?!\.)(?!(?:node_modules|${HOST_FOLDERS.join("|")})\/)[^/]+`;

/** A folder that holds lines. One directly above `agents/` is a line folder, never a group, and a top-level `docs/` is never one. */
function optionalGroup(group: string): string {
  return String.raw`(?:(?!docs\/)${group}\/(?!agents\/))?`;
}

const PIPELINE_FILE = new RegExp(String.raw`^(${optionalGroup(`(${FOLDER})`)}(${FOLDER}))\/(assembly-line|pipeline)\.yaml$`);

/** The name a line's file has. */
export const LINE_FILE = "assembly-line.yaml";

/** The name it had, still read. */
export const FORMER_LINE_FILE = "pipeline.yaml";
const AGENT_FILE = new RegExp(String.raw`^${optionalGroup(`(${FOLDER})`)}(${FOLDER})\/agents\/([^/]+?)(\.extra)?\.md$`);

/** A file of a collection: its path from the collection's root, and its text. */
export interface CollectionFile {
  path: string;
  text: string;
}

/** Where a line's file sits: its line folder's name, that folder's path, and the group folder above it, undefined for a top-level line folder. */
export interface LineFilePlace {
  folder: string;
  folderPath: string;
  group: string | undefined;
}

export function lineFilePlaceOf(path: string): LineFilePlace | undefined {
  const match = PIPELINE_FILE.exec(path);

  return match ? { folderPath: match[1], group: match[2], folder: match[3] } : undefined;
}

/** The name of the line folder a line's file sits in. */
export function pipelineFolderOf(path: string): string | undefined {
  return lineFilePlaceOf(path)?.folder;
}

/** The line folder a line's file sits in, with its group folder if it has one. */
export function lineFolderPathOf(path: string): string | undefined {
  return lineFilePlaceOf(path)?.folderPath;
}

export function agentFileOf(path: string): { agent: string; isExtension: boolean } | undefined {
  const place = agentFilePlaceOf(path);

  return place && { agent: place.agent, isExtension: place.isExtension };
}

/** The group folder an agent file sits in, undefined for a top-level line folder or a path that is no agent file. */
export function agentFileGroupOf(path: string): string | undefined {
  return agentFilePlaceOf(path)?.group;
}

/** Where an agent file sits: the agent it names, and its line folder with the group folder above it, undefined for a top-level line folder. */
export interface AgentFilePlace {
  agent: string;
  isExtension: boolean;
  folder: string;
  group: string | undefined;
}

export function agentFilePlaceOf(path: string): AgentFilePlace | undefined {
  const match = AGENT_FILE.exec(path);

  return match ? { agent: match[3], isExtension: Boolean(match[4]), folder: match[2], group: match[1] } : undefined;
}

/** A markdown or YAML file inside a line folder: read, or refused as a path a collection does not read. A file at the top, under `docs/`, under a host folder, under a dot folder or under a `node_modules` folder at any depth is not the collection's. */
const LINE_FOLDER_FILE = new RegExp(String.raw`^(?!(?:docs|${HOST_FOLDERS.join("|")})\/)(?!(?:.*\/)?node_modules\/)[^./][^/]*\/.+\.(md|ya?ml)$`);

export function isCollectionFile(path: string): boolean {
  return LINE_FOLDER_FILE.test(path);
}

/** A path a collection reads: a pipeline or an agent file. */
export function isReadPath(path: string): boolean {
  return pipelineFolderOf(path) !== undefined || agentFileOf(path) !== undefined;
}
