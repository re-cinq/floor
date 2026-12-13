import { useCallback, useEffect, useState } from "react";
import type { ClusterListing, CollectionView, Effort, ModelRow, ModelsListing } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { useExperimentProblems } from "./use-experiment-problems";
import { useReadExperiment } from "./use-read-experiment";

export interface Arm { model: string; effort?: Effort }
export type RunsOn = "local" | { floor: string; cluster: string };

/** The edits of one experiment: Line, Station and the ticked arms, with what was last saved so unsaved edits show. */
export function useExperimentEdit(studio: StudioConnection, collection: CollectionView, experimentId: string) {
  const [line, setLine] = useState("");
  const [station, setStation] = useState("");
  const [arms, setArms] = useState<Arm[]>([]);
  const [runsOn, setRunsOn] = useState<RunsOn>("local");
  const [savedKey, setSavedKey] = useState("");
  const [saves, setSaves] = useState(0);

  const experiment = useReadExperiment(studio, experimentId, (read) => {
    const readArms = armsOf(read.arms);
    const agentModel = agentModelOf(collection, String(read.line), String(read.station));
    const startArms = readArms.length === 0 && agentModel ? [{ model: agentModel }] : readArms;

    setLine(String(read.line));
    setStation(String(read.station));
    setArms(startArms);
    setRunsOn(runsOnOf(read.runs_on));
    setSavedKey(JSON.stringify({ line: read.line, station: read.station, arms: readArms, runsOn: runsOnOf(read.runs_on) }));
  });
  const edited = experiment && { ...experiment, line, station, arms, runs_on: runsOn };
  const problems = useExperimentProblems(studio, edited);

  const models = useModelRows(studio, runsOn);
  const { clusters } = useClusters(studio);

  const dirty = edited !== undefined && JSON.stringify({ line, station, arms, runsOn }) !== savedKey;

  const save = async () => {
    await studio.saveExperiment(experimentId, { ...experiment, line, station, arms, runs_on: runsOn });
    setSavedKey(JSON.stringify({ line, station, arms, runsOn }));
    setSaves((count) => count + 1);
  };

  return { experiment, line, setLine, station, setStation, arms, setArms, runsOn, setRunsOn, clusters, ...models, problems, dirty, save, saves };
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
