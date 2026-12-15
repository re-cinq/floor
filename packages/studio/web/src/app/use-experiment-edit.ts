import { useCallback, useEffect, useState } from "react";
import type { ClusterListing, CollectionView, Effort, ModelRow, ModelsListing } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { useExperimentProblems } from "./use-experiment-problems";
import { useReadExperiment } from "./use-read-experiment";

export interface Arm { model: string; effort?: Effort }
export type RunsOn = "local" | { floor: string; cluster: string };

/** The edits of one experiment: Line, Station and the ticked arms, with what was last saved so unsaved edits show. */
export function useExperimentEdit(studio: StudioConnection, collection: CollectionView, experimentId: string) {
  const [doc, setDoc] = useState<Record<string, unknown>>({});
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [savedKey, setSavedKey] = useState("");
  const [saves, setSaves] = useState(0);

  const experiment = useReadExperiment(studio, experimentId, (read) => {
    const readArms = armsOf(read.arms);
    const agentModel = agentModelOf(collection, String(read.line), String(read.station));
    const startArms = readArms.length === 0 && agentModel ? [{ model: agentModel }] : readArms;

    setDoc({ ...read, arms: startArms });
    setTyped(undefined);
    setSavedKey(JSON.stringify({ ...read, arms: readArms }));
  });
  const line = String(doc.line ?? "");
  const station = String(doc.station ?? "");
  const arms = armsOf(doc.arms);
  const runsOn = runsOnOf(doc.runs_on);
  const patch = (fields: Record<string, unknown>) => {
    setDoc((earlier) => ({ ...earlier, ...fields }));
    setTyped(undefined);
  };
  const setLine = (value: string) => patch({ line: value });
  const setStation = (value: string) => patch({ station: value });
  const setArms = (value: Arm[]) => patch({ arms: value });
  const setRunsOn = (value: RunsOn) => patch({ runs_on: value });

  const json = typed ?? JSON.stringify(doc, null, 2);
  const parseError = typed === undefined ? undefined : parseProblem(typed);
  const setJson = (text: string) => {
    setTyped(text);
    const parsed = parseObject(text);

    if (parsed) setDoc(parsed);
  };

  const edited = experiment && { ...doc, line, station, arms, runs_on: runsOn };
  const schemaProblems = useExperimentProblems(studio, parseError ? undefined : edited);
  const problems = parseError ? [parseError] : schemaProblems;

  const models = useModelRows(studio, runsOn);
  const { clusters } = useClusters(studio);

  const dirty = edited !== undefined && problems.length === 0 && JSON.stringify(edited) !== savedKey;

  const save = async () => {
    await studio.saveExperiment(experimentId, edited ?? doc);
    setSavedKey(JSON.stringify(edited));
    setSaves((count) => count + 1);
  };

  return { experiment, line, setLine, station, setStation, arms, setArms, runsOn, setRunsOn, json, setJson, clusters, ...models, problems, dirty, save, saves };
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);

    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function parseProblem(text: string): string | undefined {
  try {
    const value: unknown = JSON.parse(text);

    return typeof value === "object" && value !== null && !Array.isArray(value) ? undefined : "experiment.json must be a JSON object";
  } catch (error) {
    return `experiment.json is not valid JSON: ${(error as Error).message}`;
  }
}

/** The models this machine can run with the CLIs found, asked again on `refresh`, the reason a listing was refused, and the names added by hand. */
function useModelRows(studio: StudioConnection, runsOn: RunsOn) {
  const [rows, setRows] = useState<ModelRow[] | undefined>(undefined);
  const [clis, setClis] = useState<ModelsListing["clis"]>([]);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [added, setAdded] = useState<string[]>([]);
  const refresh = useCallback(() => {
    studio.listModels(runsOn).then(
      (listing) => {
        setRows(listing.models);
        setClis(listing.clis);
        setRefusal(undefined);
      },
      (error: Error) => {
        setRows((earlier) => earlier ?? []);
        setRefusal(error.message);
      },
    );
  }, [studio, JSON.stringify(runsOn)]);

  useEffect(refresh, [refresh]);

  return { rows, clis, refusal, added, setAdded, refresh };
}

/** The floors and clusters of floors.json, asked once when the experiment opens. */
function useClusters(studio: StudioConnection) {
  const [clusters, setClusters] = useState<ClusterListing | undefined>(undefined);

  useEffect(() => {
    studio.listClusters().then(setClusters, () => undefined);
  }, [studio]);

  return { clusters };
}

function runsOnOf(value: unknown): RunsOn {
  return typeof value === "object" && value !== null ? (value as RunsOn) : "local";
}

export function agentModelOf(collection: CollectionView, line: string, station: string): string | undefined {
  const model = agentSettingsOf(nodesOf(collection, line), station)["model"];

  return typeof model === "string" ? model : undefined;
}

function nodesOf(collection: CollectionView, line: string) {
  const { lines } = collection;

  return lines.find((candidate) => candidate.id === line)?.nodes ?? [];
}

function agentSettingsOf(nodes: CollectionView["lines"][number]["nodes"], station: string): Record<string, unknown> {
  const node = nodes.find((candidate) => candidate.id === station);

  return node?.agent?.settings ?? {};
}

function armsOf(value: unknown): Arm[] {
  return Array.isArray(value) ? (value as Arm[]) : [];
}
