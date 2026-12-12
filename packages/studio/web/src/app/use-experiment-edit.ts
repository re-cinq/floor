import { useCallback, useEffect, useState } from "react";
import type { CollectionView, Effort, ModelRow, ModelsListing } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { useExperimentProblems } from "./use-experiment-problems";
import { useReadExperiment } from "./use-read-experiment";

export interface Arm { model: string; effort?: Effort }

/** The edits of one experiment: Line, Station and the ticked arms, with what was last saved so unsaved edits show. */
export function useExperimentEdit(studio: StudioConnection, collection: CollectionView, experimentId: string) {
  const [line, setLine] = useState("");
  const [station, setStation] = useState("");
  const [arms, setArms] = useState<Arm[]>([]);
  const [savedKey, setSavedKey] = useState("");
  const [saves, setSaves] = useState(0);

  const experiment = useReadExperiment(studio, experimentId, (read) => {
    const readArms = armsOf(read.arms);
    const agentModel = agentModelOf(collection, String(read.line), String(read.station));
    const startArms = readArms.length === 0 && agentModel ? [{ model: agentModel }] : readArms;

    setLine(String(read.line));
    setStation(String(read.station));
    setArms(startArms);
    setSavedKey(JSON.stringify({ line: read.line, station: read.station, arms: readArms }));
  });
  const edited = experiment && { ...experiment, line, station, arms };
  const problems = useExperimentProblems(studio, edited);

  const models = useModelRows(studio);

  const dirty = edited !== undefined && JSON.stringify({ line, station, arms }) !== savedKey;

  const save = async () => {
    await studio.saveExperiment(experimentId, { ...experiment, line, station, arms });
    setSavedKey(JSON.stringify({ line, station, arms }));
    setSaves((count) => count + 1);
  };

  return { experiment, line, setLine, station, setStation, arms, setArms, ...models, problems, dirty, save, saves };
}

/** The models this machine can run with the CLIs found, asked again on `refresh`, the reason a listing was refused, and the names added by hand. */
function useModelRows(studio: StudioConnection) {
  const [rows, setRows] = useState<ModelRow[] | undefined>(undefined);
  const [clis, setClis] = useState<ModelsListing["clis"]>([]);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [added, setAdded] = useState<string[]>([]);
  const refresh = useCallback(() => {
    studio.listModels().then(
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
  }, [studio]);

  useEffect(refresh, [refresh]);

  return { rows, clis, refusal, added, setAdded, refresh };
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
