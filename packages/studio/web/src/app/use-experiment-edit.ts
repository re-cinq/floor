import { useCallback, useEffect, useState } from "react";
import type { ClusterListing, CollectionView, Effort, ModelRow, ModelsListing } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { useExperimentProblems } from "./use-experiment-problems";
import { useReadExperiment } from "./use-read-experiment";

export interface Arm { model: string; effort?: Effort }
export type RunsOn = "local" | { floor: string; cluster: string };

type Document = ReturnType<typeof useDocument>;

/** The edits of one experiment: Line, Station and the ticked arms, with what was last saved so unsaved edits show. */
export function useExperimentEdit(studio: StudioConnection, collection: CollectionView, experimentId: string) {
  const document = useDocument(studio, collection, experimentId);
  const fields = useFields(document);
  const models = useModelRows(studio, fields.runsOn);
  const { clusters } = useClusters(studio);
  const text = useJsonText(document);
  const edited = document.experiment && withForm(document.doc, fields.arms);
  const problems = useProblems(studio, text.parseError, edited);
  const saving = useSaving(studio, experimentId, document, problems.length === 0 ? edited : undefined);

  return { experiment: document.experiment, edited, ...fields, json: text.json, setJson: text.setJson, clusters, ...models, problems, ...saving };
}

/** The experiment as read, the document being edited, the JSON text typed over it and the key of what was last saved. */
function useDocument(studio: StudioConnection, collection: CollectionView, experimentId: string) {
  const [doc, setDoc] = useState<Record<string, unknown>>({});
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [savedKey, setSavedKey] = useState("");
  const experiment = useReadExperiment(studio, experimentId, (read) => {
    const readArms = armsOf(read.arms);
    const agentModel = agentModelOf(collection, String(read.line), String(read.station));
    const startArms = readArms.length === 0 && agentModel ? [{ model: agentModel }] : readArms;

    setDoc({ ...read, arms: startArms });
    setTyped(undefined);
    setSavedKey(JSON.stringify(withForm(read, readArms)));
  });

  return { experiment, doc, setDoc, typed, setTyped, savedKey, setSavedKey };
}

/** The form's fields, read from the document and written back into it. */
function useFields({ doc, setDoc, setTyped }: Document) {
  const patch = (fields: Record<string, unknown>) => {
    setDoc((earlier) => ({ ...earlier, ...fields }));
    setTyped(undefined);
  };

  return {
    line: String(doc.line ?? ""),
    station: String(doc.station ?? ""),
    arms: armsOf(doc.arms),
    runsOn: runsOnOf(doc.runs_on),
    setLine: (value: string) => patch({ line: value }),
    setStation: (value: string) => patch({ station: value }),
    setArms: (value: Arm[]) => patch({ arms: value }),
    setRunsOn: (value: RunsOn) => patch({ runs_on: value }),
  };
}

/** The JSON under the form: what was typed, or the document when nothing was typed since the form last changed it. */
function useJsonText({ doc, setDoc, typed, setTyped }: Document) {
  const parseError = typed === undefined ? undefined : parseProblem(typed);

  const setJson = (text: string) => {
    const parsed = parseObject(text);

    setTyped(text);
    if (parsed) setDoc(parsed);
  };

  return { json: typed ?? JSON.stringify(doc, null, 2), parseError, setJson };
}

function useProblems(studio: StudioConnection, parseError: string | undefined, edited: Record<string, unknown> | undefined) {
  const schemaProblems = useExperimentProblems(studio, parseError ? undefined : edited);

  return parseError ? [parseError] : schemaProblems;
}

function useSaving(studio: StudioConnection, experimentId: string, { doc, savedKey, setSavedKey }: Document, valid: Record<string, unknown> | undefined) {
  const [saves, setSaves] = useState(0);
  const dirty = valid !== undefined && JSON.stringify(valid) !== savedKey;

  const save = async () => {
    await studio.saveExperiment(experimentId, valid ?? doc);
    setSavedKey(JSON.stringify(valid));
    setSaves((count) => count + 1);
  };

  return { dirty, save, saves };
}

/** The document with the form's fields filled in, so a read and an edit of the same experiment compare equal. */
function withForm(doc: Record<string, unknown>, arms: Arm[]): Record<string, unknown> {
  return { ...doc, line: String(doc.line ?? ""), station: String(doc.station ?? ""), arms, runs_on: runsOnOf(doc.runs_on) };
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
