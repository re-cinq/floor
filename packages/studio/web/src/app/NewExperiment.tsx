import { useState } from "react";
import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import styles from "./experiment.module.css";
import LabelledTextField from "./LabelledTextField";

/** Asks for an id and creates `experiments/<id>/`, starting from `copyOf` when given; a refusal never overwrites a folder. */
export default function NewExperiment({ studio, collection, onCreated, copyOf, onAsking, start }: { studio: StudioConnection; collection: CollectionView; onCreated: (id: string) => void; copyOf?: string; onAsking?: (state: "asking" | "idle") => void; start?: { line: string; station: string } }) {
  const [state, setState] = useState<"idle" | "asking">("idle");
  const [id, setId] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);

  const open = () => {
    setState("asking");
    onAsking?.("asking");
  };

  const close = () => {
    setState("idle");
    setId("");
    setRefusal(null);
    onAsking?.("idle");
  };

  if (state === "idle") return <button type="button" className={styles.quiet} onClick={open}>{copyOf ? "Duplicate" : "New experiment"}</button>;

  const create = () => {
    const done = () => {
      close();
      onCreated(id);
    };

    createExperiment(studio, collection, id, { copyOf, start }).then(done, (reason: Error) => setRefusal(reason.message));
  };

  return <AskingForm verb={copyOf ? "Duplicate" : "Create"} id={id} refusal={refusal} onId={setId} onCreate={create} onCancel={close} />;
}

interface AskingFormProps { verb: string; id: string; refusal: string | null; onId: (id: string) => void; onCreate: () => void; onCancel: () => void }

function AskingForm({ verb, id, refusal, onId, onCreate, onCancel }: AskingFormProps) {
  return (
    <div className={styles.asking}>
      <LabelledTextField label="Experiment id" value={id} onChange={onId} />
      <div className={styles.fields}>
        <button type="button" onClick={onCreate}>{verb}</button>
        <button type="button" className={styles.quiet} onClick={onCancel}>Cancel</button>
      </div>
      {refusal && <p role="alert">{refusal}</p>}
    </div>
  );
}

function createExperiment(studio: StudioConnection, collection: CollectionView, id: string, from: { copyOf?: string; start?: { line: string; station: string } }): Promise<unknown> {
  return startingPointOf(studio, collection, from).then((experiment) => studio.request("experiment.create", { experiment_id: id, experiment }));
}

function startingPointOf(studio: StudioConnection, collection: CollectionView, { copyOf, start }: { copyOf?: string; start?: { line: string; station: string } }): Promise<Record<string, unknown>> {
  if (!copyOf) return Promise.resolve({ ...skeletonOf(collection), ...start });

  return studio.request("experiment.read", { experiment_id: copyOf }).then((read) => (read as { experiment: Record<string, unknown> }).experiment);
}

/** The experiment a New starts from: the first line and its first agent station, everything else for the editor to fill. No judge: it is optional. */
function skeletonOf(collection: CollectionView): Record<string, unknown> {
  const firstLine = collection.lines.find(Boolean);

  return {
    line: firstLine?.id ?? "",
    station: firstAgentStationOf(firstLine),
    runs_on: "local",
    subject: { repo: "", checks: [] },
    tasks: [],
    arms: [],
    replicates: 1,
    parallel: 1,
    budget_usd: 0,
  };
}

function firstAgentStationOf(line: CollectionView["lines"][number] | undefined): string {
  const nodes = line?.nodes ?? [];

  return nodes.find((node) => node.kind === "agent")?.id ?? "";
}
